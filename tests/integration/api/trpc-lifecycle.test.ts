import { TEST_WORKER_ENV } from "../../helpers/worker-env";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import { trpcServer } from "@hono/trpc-server";
import { API_PATHS } from "@/shared/constants/api";
import { httpErrorResponseSchema } from "@/shared/schemas/errors";
import { requestContextMiddleware } from "@/worker/middleware/request-context";
import { publicProcedure, router } from "@/worker/trpc/trpc";
import type { WorkerAppEnv } from "@/worker/types";
import { createApp } from "@/worker/app";

afterEach(() => vi.useRealTimers());

describe("tRPC request lifecycle regressions", () => {
  it("does not execute a tRPC procedure for a pre-aborted request", async () => {
    const client = new AbortController();
    client.abort("private cancellation reason");

    const response = await createApp().request(
      "/api/v1/trpc/system.ping",
      { signal: client.signal },
      TEST_WORKER_ENV,
    );

    expect(response.status).toBe(499);
    const body = await response.text();
    expect(body).not.toContain("pong");
    expect(body).not.toContain("private cancellation reason");
  });

  it("rejects a genuinely slow tRPC procedure instead of returning late success", async () => {
    vi.useFakeTimers();
    const testRouter = router({
      slow: publicProcedure.query(async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 40));
        return { message: "private-late-success" };
      }),
    });
    const app = new Hono<WorkerAppEnv>();
    app.use(
      "*",
      requestContextMiddleware(() => 20),
    );
    app.use(
      `${API_PATHS.trpc}/*`,
      trpcServer({
        router: testRouter,
        endpoint: API_PATHS.trpc,
        createContext: (_opts, c) => c.get("requestContext"),
      }),
    );

    const pending = app.request(`${API_PATHS.trpc}/slow`, undefined, TEST_WORKER_ENV);
    await vi.advanceTimersByTimeAsync(40);
    const response = await pending;
    expect(response.status).toBe(504);
    const body = await response.text();
    expect(body).not.toContain("private-late-success");
    expect(httpErrorResponseSchema.parse(JSON.parse(body)).error.code).toBe("DEADLINE_EXCEEDED");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects late tRPC responses following a client disconnect", async () => {
    const client = new AbortController();
    let entered!: () => void;
    const enteredProcedure = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const testRouter = router({
      slow: publicProcedure.query(async ({ ctx }) => {
        const aborted = new Promise<void>((resolve) => {
          ctx.signal.addEventListener("abort", () => resolve(), { once: true });
        });
        entered();
        await aborted;
        return { message: "private-late-success" };
      }),
    });
    const app = new Hono<WorkerAppEnv>();
    app.use("*", requestContextMiddleware());
    app.use(
      `${API_PATHS.trpc}/*`,
      trpcServer({
        router: testRouter,
        endpoint: API_PATHS.trpc,
        createContext: (_opts, c) => c.get("requestContext"),
      }),
    );

    const pending = app.request(
      `${API_PATHS.trpc}/slow`,
      { signal: client.signal },
      TEST_WORKER_ENV,
    );
    await enteredProcedure;
    client.abort("private client reason");
    const response = await pending;
    expect(response.status).toBe(499);
    const body = await response.text();
    expect(body).not.toContain("private-late-success");
    expect(body).not.toContain("private client reason");
    expect(httpErrorResponseSchema.parse(JSON.parse(body)).error.code).toBe("CLIENT_CANCELLED");
  });

  it("isolates request IDs across concurrent single and batched calls", async () => {
    const app = createApp();
    const [single, batch] = await Promise.all([
      app.request("/api/v1/trpc/system.ping", undefined, TEST_WORKER_ENV),
      app.request(
        "/api/v1/trpc/system.ping,system.version?batch=1&input=%7B%7D",
        undefined,
        TEST_WORKER_ENV,
      ),
    ]);

    expect(single.status).toBe(200);
    expect(batch.status).toBe(200);
    const singleId = single.headers.get("X-Request-Id");
    const batchId = batch.headers.get("X-Request-Id");
    expect(singleId).toBeTruthy();
    expect(batchId).toBeTruthy();
    expect(singleId).not.toBe(batchId);
    const results = await batch.json();
    expect(Array.isArray(results)).toBe(true);
    expect(results).toHaveLength(2);
  });
});
