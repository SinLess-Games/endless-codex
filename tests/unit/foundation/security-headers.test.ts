import { describe, expect, it } from "vitest";
import { createApp } from "@/worker/app";

describe("Phase 2.5 API security headers", () => {
  it("applies defensive headers to API success responses", async () => {
    const response = await createApp().request("http://localhost/api/v1/health");
    expect(response.status).toBe(200);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("x-frame-options")).toBe("DENY");
    expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("applies defensive headers to unknown API responses", async () => {
    const response = await createApp().request("http://localhost/api/v1/not-found");
    expect(response.status).toBe(404);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("does not impose API-specific headers on non-API responses", async () => {
    const response = await createApp().request("http://localhost/unknown");
    expect(response.headers.get("x-frame-options")).toBeNull();
  });
  it("protects early request initialization failures", async () => {
    const response = await createApp().request(
      "https://endless-codex.com/api/v1/health",
      undefined,
      { APP_ENV: "invalid-private-value" } as unknown as Env,
    );
    expect(response.status).toBe(500);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.text()).not.toContain("invalid-private-value");
  });
});
