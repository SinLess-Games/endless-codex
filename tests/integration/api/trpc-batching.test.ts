import { describe, expect, it, vi } from "vitest";
import { createApp } from "@/worker/app";

describe("tRPC batch protection", () => {
  it("rejects more than ten procedures before dispatch", async () => {
    const procedures = Array(11).fill("system.ping").join(",");
    const response = await createApp().request(`/api/v1/trpc/${procedures}?batch=1`);
    expect(response.status).toBe(400);
  });

  it.each(["system.ping,", ",system.ping", "system.ping,,system.version"])(
    "rejects malformed procedure path %s",
    async (procedures) => {
      const response = await createApp().request(`/api/v1/trpc/${procedures}?batch=1`);
      expect(response.status).toBe(400);
    },
  );

  it("charges a batch by procedure count using the native limiter", async () => {
    const limit = vi.fn(async () => ({ success: true }));
    const response = await createApp().request(
      "/api/v1/trpc/system.ping,system.version?batch=1&input=%7B%7D",
      { headers: { "cf-connecting-ip": "192.0.2.1" } },
      { APP_ENV: "development", ANONYMOUS_RATE_LIMITER: { limit } } as never,
    );
    expect(limit).toHaveBeenCalledWith({ key: "192.0.2.1", delta: 2 });
    expect(response.status).toBe(200);
  });
  it("rejects encoded separators in an oversized batch before calling the limiter", async () => {
    const limit = vi.fn().mockResolvedValue({ success: true });
    const procedures = Array(11).fill("system.ping").join("%2C");
    const response = await createApp().request(
      "/api/v1/trpc/" + procedures + "?batch=1",
      {
        headers: { "CF-Connecting-IP": "192.0.2.1" },
      },
      { APP_ENV: "test", ANONYMOUS_RATE_LIMITER: { limit } } as unknown as Env,
    );
    expect(response.status).toBe(400);
    expect(limit).not.toHaveBeenCalled();
  });

  it("charges encoded separators using the same procedure count as tRPC", async () => {
    const limit = vi.fn().mockResolvedValue({ success: true });
    const response = await createApp().request(
      "/api/v1/trpc/system.ping%2Csystem.version?batch=1&input=%7B%7D",
      {
        headers: { "CF-Connecting-IP": "192.0.2.1" },
      },
      { APP_ENV: "test", ANONYMOUS_RATE_LIMITER: { limit } } as unknown as Env,
    );
    expect(response.status).toBe(200);
    expect(limit).toHaveBeenCalledWith({ key: "192.0.2.1", delta: 2 });
    expect(await response.json()).toHaveLength(2);
  });
});
