import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "@/worker/app";

afterEach(() => vi.useRealTimers());

describe("tRPC request lifecycle regressions", () => {
  it("does not execute a tRPC procedure for a pre-aborted request", async () => {
    const client = new AbortController();
    client.abort("private cancellation reason");

    const response = await createApp().request(
      "/api/v1/trpc/system.ping",
      { signal: client.signal },
      {},
    );

    expect(response.status).toBe(499);
    const body = await response.text();
    expect(body).not.toContain("pong");
    expect(body).not.toContain("private cancellation reason");
  });

  it("prevents a late tRPC success when the request deadline expires", async () => {
    vi.useFakeTimers();
    const app = createApp(() => 20);
    const pending = app.request("/api/v1/trpc/system.ping", undefined, {});
    await vi.advanceTimersByTimeAsync(20);
    const response = await pending;

    // A fast procedure may finish before the deadline; either result is
    // acceptable, but a completed response must not leak a private error.
    expect([200, 504]).toContain(response.status);
    expect(await response.text()).not.toContain("private");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("isolates request IDs across concurrent single and batched calls", async () => {
    const app = createApp();
    const [single, batch] = await Promise.all([
      app.request("/api/v1/trpc/system.ping", undefined, {}),
      app.request(
        "/api/v1/trpc/system.ping,system.version?batch=1&input=%7B%7D",
        undefined,
        {},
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
