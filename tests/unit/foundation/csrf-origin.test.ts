import { TEST_WORKER_ENV } from "../../helpers/worker-env";
import { describe, expect, it } from "vitest";
import { createApp } from "@/worker/app";

const api = "https://endless-codex.com/api/v1/health";

function request(method: string, headers?: HeadersInit, url = api) {
  return createApp().request(url, { method, headers });
}

describe("Phase 2.5 cross-site request guard", () => {
  it("blocks cross-site unsafe API requests", async () => {
    const response = await request("POST", {
      Origin: "https://attacker.example",
      "Sec-Fetch-Site": "cross-site",
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("rejects an untrusted origin even when fetch metadata claims same-origin", async () => {
    const response = await request("POST", {
      Origin: "https://attacker.example",
      "Sec-Fetch-Site": "same-origin",
    });
    expect(response.status).toBe(403);
  });

  it("rejects a mismatched origin with no fetch metadata", async () => {
    const response = await request("POST", { Origin: "https://attacker.example" });
    expect(response.status).toBe(403);
  });

  it("rejects the opaque null origin", async () => {
    const response = await request("POST", { Origin: "null" });
    expect(response.status).toBe(403);
  });

  it("rejects the production origin when fetch metadata says cross-site", async () => {
    const response = await request("POST", {
      Origin: "https://endless-codex.com",
      "Sec-Fetch-Site": "cross-site",
    });
    expect(response.status).toBe(403);
  });

  it("allows a matching origin to reach normal method handling", async () => {
    const response = await request("POST", { Origin: "https://endless-codex.com" });
    expect(response.status).toBe(405);
  });

  it("allows trusted-origin requests to reach normal method handling", async () => {
    const response = await request("POST", {
      Origin: "https://endless-codex.com",
      "Sec-Fetch-Site": "same-origin",
    });
    expect(response.status).toBe(405);
  });

  it("rejects an unsafe request with no origin, referer, or fetch metadata", async () => {
    const response = await request("POST");
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: "Forbidden" });
  });

  it.each(["PUT", "PATCH", "DELETE"])(
    "rejects %s when no same-origin signal is present",
    async (method) => {
      const response = await request(method);
      expect(response.status).toBe(403);
    },
  );

  it("allows an origin-less POST when fetch metadata says same-origin", async () => {
    const response = await request("POST", { "Sec-Fetch-Site": "same-origin" });
    expect(response.status).toBe(405);
  });

  it("does not treat same-site fetch metadata as same-origin", async () => {
    const response = await request("POST", { "Sec-Fetch-Site": "same-site" });
    expect(response.status).toBe(403);
  });

  it("allows an origin-less POST with a same-origin referer", async () => {
    const response = await request("POST", { Referer: "https://endless-codex.com/play" });
    expect(response.status).toBe(405);
  });

  it("rejects an origin-less POST with a foreign referer", async () => {
    const response = await request("POST", { Referer: "https://attacker.example/phish" });
    expect(response.status).toBe(403);
  });

  it("rejects a lookalike referer that only prefixes the production origin", async () => {
    const response = await request("POST", {
      Referer: "https://endless-codex.com.evil.example/phish",
    });
    expect(response.status).toBe(403);
  });

  it("rejects a referer that includes userinfo", async () => {
    const response = await request("POST", {
      Referer: "https://user:pass@endless-codex.com/play",
    });
    expect(response.status).toBe(403);
  });

  it("fails closed when a foreign referer contradicts same-origin fetch metadata", async () => {
    const response = await request("POST", {
      Referer: "https://attacker.example/phish",
      "Sec-Fetch-Site": "same-origin",
    });
    expect(response.status).toBe(403);
  });

  it("allows a packaged Tauri referer without origin, including cross-site metadata", async () => {
    const windows = await request("POST", {
      Referer: "http://tauri.localhost/index.html",
      "Sec-Fetch-Site": "cross-site",
    });
    const apple = await request("POST", {
      Referer: "tauri://localhost/index.html",
      "Sec-Fetch-Site": "cross-site",
    });
    expect(windows.status).toBe(405);
    expect(apple.status).toBe(405);
  });

  it("rejects a production referer when fetch metadata says cross-site", async () => {
    const response = await request("POST", {
      Referer: "https://endless-codex.com/play",
      "Sec-Fetch-Site": "cross-site",
    });
    expect(response.status).toBe(403);
  });

  it("allows the request's own loopback origin only in development and test", async () => {
    const url = "http://127.0.0.1:8787/api/v1/health";
    const headers = { Origin: "http://127.0.0.1:8787" };
    const local = await createApp().request(url, { method: "POST", headers }, TEST_WORKER_ENV);
    const production = await createApp().request(url, { method: "POST", headers });
    expect(local.status).toBe(405);
    expect(production.status).toBe(403);
  });

  it("does not block safe methods that omit origin", async () => {
    const get = await createApp().request(api);
    const head = await request("HEAD");
    const options = await request("OPTIONS");
    expect(get.status).toBe(200);
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(options.status).not.toBe(403);
  });

  it("does not block safe GET requests based on Origin", async () => {
    const response = await createApp().request(api, {
      headers: { Origin: "https://attacker.example" },
    });
    expect(response.status).toBe(200);
  });

  it("does not apply the guard outside the API", async () => {
    const response = await request("POST", undefined, "https://endless-codex.com/missing");
    expect(response.status).toBe(404);
  });
  it("isolates hosted development and production unsafe requests", async () => {
    for (const [environment, own, other] of [
      ["development", "https://dev.endless-codex.com", "https://endless-codex.com"],
      ["production", "https://endless-codex.com", "https://dev.endless-codex.com"],
    ]) {
      for (const origin of [own, other]) {
        const response = await createApp().request(
          own + "/api/v1/health",
          { method: "POST", headers: { Origin: origin, "CF-Connecting-IP": "192.0.2.1" } },
          {
            APP_ENV: environment,
            HEALTH_RATE_LIMITER: { limit: async () => ({ success: true }) },
          } as unknown as Env,
        );
        expect(response.status).toBe(origin === own ? 405 : 403);
      }
    }
  });
});
