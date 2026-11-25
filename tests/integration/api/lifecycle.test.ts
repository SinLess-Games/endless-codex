import { TEST_WORKER_ENV } from "../../helpers/worker-env";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HTTPException } from "hono/http-exception";
import { httpErrorResponseSchema } from "@/shared/schemas/errors";
import { createApp } from "@/worker/app";
import { ConflictError } from "@/worker/lib/errors/app-error";

afterEach(() => vi.useRealTimers());

describe("HTTP request lifecycle", () => {
  it("exposes an isolated context with explicit API version and request budget", async () => {
    const app = createApp();
    app.get("/api/v1/test-context", (c) => {
      const ctx = c.get("requestContext");
      return c.json({
        requestId: ctx.requestId,
        apiVersion: ctx.apiVersion,
        budget: ctx.deadline.expiresAt - ctx.startedAt,
        sharedSignal: ctx.signal === ctx.deadline.signal,
        frozen: Object.isFrozen(ctx),
      });
    });
    const res = await app.request("/api/v1/test-context", undefined, TEST_WORKER_ENV);
    expect(await res.json()).toEqual({
      requestId: res.headers.get("X-Request-Id"),
      apiVersion: "v1",
      budget: 15_000,
      sharedSignal: true,
      frozen: true,
    });
  });

  it("maps typed errors without exposing causes", async () => {
    const app = createApp();
    app.get("/api/test-conflict", () => {
      throw new ConflictError("private");
    });
    const res = await app.request("/api/test-conflict", undefined, TEST_WORKER_ENV);
    expect(res.status).toBe(409);
    expect(httpErrorResponseSchema.parse(await res.json()).error.code).toBe("CONFLICT");
  });

  it("sanitizes framework exceptions and non-Error throws", async () => {
    const app = createApp();
    app.get("/api/test-exception", () => {
      throw new HTTPException(401, { message: "private" });
    });
    app.get("/api/test-rejection", async () => {
      return Promise.reject("private");
    });
    for (const [path, status] of [
      ["/api/test-exception", 401],
      ["/api/test-rejection", 500],
    ] as const) {
      const res = await app.request(path, undefined, TEST_WORKER_ENV);
      expect(res.status).toBe(status);
      const text = await res.text();
      expect(text).not.toContain("private");
      expect(httpErrorResponseSchema.parse(JSON.parse(text)).error.requestId).toBe(
        res.headers.get("X-Request-Id"),
      );
    }
  });

  it("cancels cooperative work and returns 504", async () => {
    vi.useFakeTimers();
    const app = createApp(() => 20);
    app.get("/api/test-timeout", async (c) => {
      const { signal } = c.get("requestContext");
      await new Promise<void>((resolve) => {
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
      signal.throwIfAborted();
      return c.text("late success");
    });
    const pending = app.request("/api/test-timeout", undefined, TEST_WORKER_ENV);
    await vi.advanceTimersByTimeAsync(20);
    const res = await pending;
    expect(res.status).toBe(504);
    expect(httpErrorResponseSchema.parse(await res.json()).error.code).toBe("DEADLINE_EXCEEDED");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not return a late success from a non-cooperative handler", async () => {
    vi.useFakeTimers();
    const app = createApp(() => 20);
    app.get("/api/test-late", async (c) => {
      await new Promise<void>((resolve) => setTimeout(resolve, 40));
      c.header("Set-Cookie", "private=secret");
      c.header("Location", "/private");
      return c.text("late success");
    });
    const pending = app.request("/api/test-late", undefined, TEST_WORKER_ENV);
    await vi.advanceTimersByTimeAsync(40);
    const res = await pending;
    expect(res.status).toBe(504);
    expect(await res.text()).not.toContain("late success");
    expect(res.headers.has("Set-Cookie")).toBe(false);
    expect(res.headers.has("Location")).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects an already-aborted request without executing the handler", async () => {
    const app = createApp();
    const handler = vi.fn();
    app.get("/api/test-disconnect", (c) => {
      handler();
      return c.text("unexpected");
    });
    const client = new AbortController();
    client.abort("private");
    const res = await app.request(
      "/api/test-disconnect",
      { signal: client.signal },
      TEST_WORKER_ENV,
    );
    expect(res.status).toBe(499);
    expect(handler).not.toHaveBeenCalled();
    expect(httpErrorResponseSchema.parse(await res.json()).error.code).toBe("CLIENT_CANCELLED");
  });

  it("propagates disconnect during cooperative work", async () => {
    const app = createApp();
    const client = new AbortController();
    let ready: () => void = () => {};
    const entered = new Promise<void>((resolve) => {
      ready = resolve;
    });
    app.get("/api/test-disconnect", async (c) => {
      const { signal } = c.get("requestContext");
      const cancelled = new Promise<void>((resolve) => {
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
      ready();
      await cancelled;
      return c.text("late success");
    });
    const pending = app.request("/api/test-disconnect", { signal: client.signal }, TEST_WORKER_ENV);
    await entered;
    client.abort("private");
    const res = await pending;
    expect(res.status).toBe(499);
    expect(httpErrorResponseSchema.parse(await res.json()).error.code).toBe("CLIENT_CANCELLED");
  });

  it("does not retain failed handler headers on a sanitized error", async () => {
    const app = createApp();
    app.get("/api/test-headers", (c) => {
      c.res = new Response("private", {
        headers: { "Set-Cookie": "private=secret", Location: "/private" },
      });
      throw new Error("private");
    });
    const res = await app.request("/api/test-headers", undefined, TEST_WORKER_ENV);
    expect(res.status).toBe(500);
    expect(res.headers.has("Set-Cookie")).toBe(false);
    expect(res.headers.has("Location")).toBe(false);
    expect(await res.text()).not.toContain("private");
  });

  it("enforces correlation and no-store even for a raw Response", async () => {
    const app = createApp();
    app.get(
      "/api/test-raw",
      () =>
        new Response("ok", {
          headers: { "Cache-Control": "public", "X-Request-Id": "untrusted" },
        }),
    );
    const res = await app.request("/api/test-raw", undefined, TEST_WORKER_ENV);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(res.headers.get("X-Request-Id")).not.toBe("untrusted");
    expect(res.headers.get("X-Request-Id")).toBeTruthy();
  });

  it("disposes the timer after a normal response", async () => {
    vi.useFakeTimers();
    const res = await createApp().request("/api/v1/health", undefined, TEST_WORKER_ENV);
    expect(res.status).toBe(200);
    expect(vi.getTimerCount()).toBe(0);
  });
});
