import { QueryClient } from "@tanstack/react-query";
import { createTRPCClient, httpBatchLink, TRPCClientError } from "@trpc/client";
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "@/worker/app";
import type { AppRouter } from "@/worker/trpc/root";

const clients: QueryClient[] = [];
afterEach(() => {
  for (const client of clients) client.clear();
  clients.length = 0;
});

function createTestClient() {
  const app = createApp();
  const client = createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url: "http://localhost/api/v1/trpc",
        fetch: (input, init) =>
          app.request(
            new Request(input, init),
            undefined,
            {},
          ),
      }),
    ],
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  clients.push(queryClient);
  const trpc = createTRPCOptionsProxy<AppRouter>({ client, queryClient });
  return { client, queryClient, trpc };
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
});
