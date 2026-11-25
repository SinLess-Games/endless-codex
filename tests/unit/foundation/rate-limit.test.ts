import { describe, expect, it, vi } from "vitest";
import { createApp } from "@/worker/app";

const url = "https://endless-codex.com/api/v1/health";

describe("Phase 2.5 native rate limiting", () => {
  it("rejects when the native binding denies a request", async () => {
    const limit = vi.fn().mockResolvedValue({ success: false });
    const response = await createApp().request(
      url,
      {
        headers: { "CF-Connecting-IP": "192.0.2.1" },
      },
      {
        APP_ENV: "test",
        HEALTH_RATE_LIMITER: { limit },
      } as unknown as Env,
    );
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    expect(limit).toHaveBeenCalledWith({ key: "192.0.2.1", delta: 1 });
  });

  it("rejects production requests when native bindings are absent", async () => {
    const response = await createApp().request(url, undefined, { APP_ENV: "production" } as Env);
    expect(response.status).toBe(503);
  });

  it("never trusts forwarded IP headers as identity", async () => {
    const limit = vi.fn().mockResolvedValue({ success: true });
    const response = await createApp().request(
      url,
      {
        headers: { "X-Forwarded-For": "192.0.2.10" },
      },
      {
        APP_ENV: "test",
        HEALTH_RATE_LIMITER: { limit },
      } as unknown as Env,
    );
    expect(response.status).toBe(503);
    expect(limit).not.toHaveBeenCalled();
  });
});
