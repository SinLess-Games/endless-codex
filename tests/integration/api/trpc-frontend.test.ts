import { TEST_WORKER_ENV } from "../../helpers/worker-env";
import { QueryClient } from "@tanstack/react-query";
import { createSystemApiClient } from "@/ui/lib/trpc";
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "@/worker/app";

const clients: QueryClient[] = [];
afterEach(() => {
  for (const client of clients) client.clear();
  clients.length = 0;
});

function createTestClient() {
  const app = createApp();
  const requests: Request[] = [];
  const client = createSystemApiClient("http://localhost/api/v1/trpc", async (input, init) => {
    const request = new Request(input, init);
    requests.push(request);
    return app.request(request, undefined, TEST_WORKER_ENV);
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(queryClient);
  const trpc = createTRPCOptionsProxy<AppRouter>({ client, queryClient });
  return { client, queryClient, trpc, requests };
}

describe("tRPC frontend transport integration", () => {
  it("fetches a typed query through the real Hono handler", async () => {
    const { queryClient, trpc } = createTestClient();
    const result = await queryClient.fetchQuery(trpc.system.ping.queryOptions());
    expect(result.message).toBe("pong");
    expect(Number.isFinite(Date.parse(result.timestamp))).toBe(true);
  });

  it("fetches two typed queries using the same frontend client", async () => {
    const { queryClient, trpc } = createTestClient();
    const [ping, version] = await Promise.all([
      queryClient.fetchQuery(trpc.system.ping.queryOptions()),
      queryClient.fetchQuery(trpc.system.version.queryOptions()),
    ]);
    expect(ping.message).toBe("pong");
    expect(version.apiVersion).toBe("v1");
  });

  it("surfaces a safe typed error for an unknown procedure", async () => {
    const { client } = createTestClient();
    await expect(
      // Deliberately bypass static routing to test a malformed remote call.
      (client as unknown as { missing: { query(): Promise<unknown> } }).missing.query(),
    ).rejects.toMatchObject({
      data: expect.objectContaining({ code: "NOT_FOUND" }),
    });
  });
  it("splits concurrent requests into server-compatible batches and omits credentials", async () => {
    const { client, requests } = createTestClient();
    const result = await Promise.all(Array.from({ length: 23 }, () => client.system.ping.query()));
    expect(result).toHaveLength(23);
    expect(
      requests.map(
        (request) => decodeURIComponent(new URL(request.url).pathname).split(",").length,
      ),
    ).toEqual([10, 10, 3]);
    expect(requests.every((request) => request.credentials === "omit")).toBe(true);
  });
});
