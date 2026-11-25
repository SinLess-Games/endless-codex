import { describe, expect, it, vi } from "vitest";
import { createApp } from "@/worker/app";
import { MAX_API_BODY_BYTES } from "@/worker/middleware/body-limit";

const ping = "/api/v1/trpc/system.ping";

describe("tRPC security regressions", () => {
  it("does not grant CORS access to an untrusted origin", async () => {
    const response = await createApp().request(ping, {
      headers: { Origin: "https://untrusted.example" },
    }, {});
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("rejects an untrusted preflight", async () => {
    const response = await createApp().request(ping, {
      method: "OPTIONS",
      headers: {
        Origin: "https://untrusted.example",
        "Access-Control-Request-Method": "POST",
      },
    }, {});
    expect(response.status).toBe(403);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });

  it("rejects cross-site POST requests before tRPC dispatch", async () => {
    const response = await createApp().request(ping, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "cross-site",
        Origin: "https://untrusted.example",
      },
      body: "{}",
    }, {});
    expect(response.status).toBe(403);
    expect(await response.text()).not.toContain("pong");
  });

  it("enforces the API request body limit", async () => {
    const response = await createApp().request(ping, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "x".repeat(MAX_API_BODY_BYTES + 1),
    }, {});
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
