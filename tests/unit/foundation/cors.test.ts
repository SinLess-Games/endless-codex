import { describe, expect, it } from "vitest";
import { createApp } from "@/worker/app";

describe("Phase 2.5 API CORS", () => {
  it("permits an approved origin on GET", async () => {
    const response = await createApp().request("https://endless-codex.com/api/v1/health", {
      headers: { Origin: "https://endless-codex.com" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://endless-codex.com");
    expect(response.headers.get("vary")).toContain("Origin");
  });

  it("does not grant CORS to an untrusted origin", async () => {
    const response = await createApp().request("https://endless-codex.com/api/v1/health", {
      headers: { Origin: "https://attacker.example" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("handles allowed preflight with bounded methods and headers", async () => {
    const response = await createApp().request(
      "https://endless-codex.com/api/v1/trpc/system.ping",
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://endless-codex.com",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "content-type,authorization",
        },
      },
    );
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-max-age")).toBe("600");
  });

  it("rejects untrusted preflight and disallowed methods", async () => {
    const base = "https://endless-codex.com/api/v1/health";
    const deniedOrigin = await createApp().request(base, {
      method: "OPTIONS",
      headers: { Origin: "https://attacker.example", "Access-Control-Request-Method": "POST" },
    });
    expect(deniedOrigin.status).toBe(403);
    const deniedMethod = await createApp().request(base, {
      method: "OPTIONS",
      headers: { Origin: "https://endless-codex.com", "Access-Control-Request-Method": "DELETE" },
    });
    expect(deniedMethod.status).toBe(403);
  });
});
