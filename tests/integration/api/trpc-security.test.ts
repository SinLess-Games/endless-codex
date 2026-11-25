import { TEST_WORKER_ENV } from "../../helpers/worker-env";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "@/worker/app";
import { MAX_API_BODY_BYTES } from "@/worker/middleware/body-limit";

const ping = "/api/v1/trpc/system.ping";

describe("tRPC security regressions", () => {
  it.each(["tauri://localhost", "http://tauri.localhost"])(
    "allows exact packaged Tauri origins (%s) for preflight and POST",
    async (origin) => {
      const app = createApp();
      const preflight = await app.request(
        ping,
        {
          method: "OPTIONS",
          headers: {
            Origin: origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
          },
        },
        TEST_WORKER_ENV,
      );
      expect(preflight.status).toBe(204);
      expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe(origin);

      const request = await app.request(
        ping,
        {
          method: "POST",
          headers: {
            Origin: origin,
            "Sec-Fetch-Site": "cross-site",
            "Content-Type": "application/json",
          },
          body: "{}",
        },
        TEST_WORKER_ENV,
      );
      // Query-only procedure rejects POST at tRPC, not the CSRF boundary.
      expect(request.status).toBe(405);
      expect(request.headers.get("Access-Control-Allow-Origin")).toBe(origin);
    },
  );

  it("still rejects lookalike desktop origins", async () => {
    const response = await createApp().request(
      ping,
      {
        method: "POST",
        headers: {
          Origin: "http://tauri.localhost.evil.example",
          "Sec-Fetch-Site": "cross-site",
          "Content-Type": "application/json",
        },
        body: "{}",
      },
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(403);
    expect(response.headers.has("Access-Control-Allow-Origin")).toBe(false);
  });

  it.each(["{", '{"unexpected":"private-probe"}'])(
    "rejects invalid system input: %s",
    async (input) => {
      const response = await createApp().request(
        `${ping}?input=${encodeURIComponent(input)}`,
        undefined,
        TEST_WORKER_ENV,
      );
      expect(response.status).toBe(400);
      const body = await response.text();
      expect(body).not.toContain("private-probe");
      expect(body).not.toContain("stack");
    },
  );

  it.each(["PUT", "DELETE"])("rejects unsupported tRPC method %s", async (method) => {
    const response = await createApp().request(
      ping,
      { method, headers: { Origin: "http://localhost" } },
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(405);
    expect(await response.text()).not.toContain("stack");
  });

  it("does not grant CORS access to an untrusted origin", async () => {
    const response = await createApp().request(
      ping,
      {
        headers: { Origin: "https://untrusted.example" },
      },
      TEST_WORKER_ENV,
    );
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("rejects an untrusted preflight", async () => {
    const response = await createApp().request(
      ping,
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://untrusted.example",
          "Access-Control-Request-Method": "POST",
        },
      },
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("rejects cross-site POST requests before tRPC dispatch", async () => {
    const response = await createApp().request(
      ping,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Sec-Fetch-Site": "cross-site",
          Origin: "https://untrusted.example",
        },
        body: "{}",
      },
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain("pong");
  });

  it("enforces the API request body limit", async () => {
    const response = await createApp().request(
      ping,
      {
        method: "POST",
        headers: {
          Origin: "http://localhost",
          "Content-Type": "application/json",
          "Content-Length": String(MAX_API_BODY_BYTES + 1),
        },
        body: "x".repeat(MAX_API_BODY_BYTES + 1),
      },
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(413);
  });

  it("rejects oversized batches without calling the limiter", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const path = Array(11).fill("system.ping").join(",");
    const response = await createApp().request(
      `/api/v1/trpc/${path}?batch=1`,
      { headers: { "cf-connecting-ip": "192.0.2.10" } },
      { APP_ENV: "development", ANONYMOUS_RATE_LIMITER: { limit } } as never,
    );
    expect(response.status).toBe(400);
    expect(limit).not.toHaveBeenCalled();
  });

  it("rejects requests when the native limiter denies them", async () => {
    const limit = vi.fn(async () => ({ success: false }));
    const response = await createApp().request(
      ping,
      { headers: { "cf-connecting-ip": "192.0.2.10" } },
      { APP_ENV: "development", ANONYMOUS_RATE_LIMITER: { limit } } as never,
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("60");
    expect(limit).toHaveBeenCalledWith({ key: "192.0.2.10", delta: 1 });
  });
});
