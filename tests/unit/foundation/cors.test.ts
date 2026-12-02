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
  it("varies allowed and denied preflights by all relevant request headers", async () => {
    for (const origin of ["https://endless-codex.com", "https://foreign.example"]) {
      const response = await createApp().request("https://endless-codex.com/api/v1/health", {
        method: "OPTIONS",
        headers: { Origin: origin, "Access-Control-Request-Method": "GET" },
      });
      expect(response.status).toBe(origin === "https://endless-codex.com" ? 204 : 403);
      for (const header of [
        "origin",
        "access-control-request-method",
        "access-control-request-headers",
      ])
        expect(response.headers.get("vary")?.toLowerCase()).toContain(header);
    }
  });

  it("requires a serialized exact loopback origin, not a URL with extra components", async () => {
    const url = "http://127.0.0.1:8787/api/v1/health";
    for (const origin of [
      "http://127.0.0.1:8787/path",
      "http://user@127.0.0.1:8787",
      "http://127.0.0.1:8787?x=y",
    ]) {
      const response = await createApp().request(url, { headers: { Origin: origin } }, {
        APP_ENV: "test",
      } as Env);
      expect(response.headers.get("access-control-allow-origin")).toBeNull();
      expect(response.headers.get("vary")).toContain("Origin");
    }
  });
  it("isolates hosted development and production browser origins", async () => {
    for (const [environment, own, other] of [
      ["development", "https://dev.endless-codex.com", "https://endless-codex.com"],
      ["production", "https://endless-codex.com", "https://dev.endless-codex.com"],
    ]) {
      for (const origin of [own, other]) {
        const response = await createApp().request(
          own + "/api/v1/health",
          {
            method: "OPTIONS",
            headers: { Origin: origin, "Access-Control-Request-Method": "POST" },
          },
          { APP_ENV: environment } as unknown as Env,
        );
        expect(response.status).toBe(origin === own ? 204 : 403);
      }
    }
  });
});
