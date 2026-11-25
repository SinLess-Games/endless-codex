import { describe, expect, it } from "vitest";
import { createApp } from "@/worker/app";

describe("Phase 2.5 cross-site request guard", () => {
  it("blocks cross-site unsafe API requests", async () => {
    const response = await createApp().request("https://endless-codex.com/api/v1/health", {
      method: "POST",
      headers: { Origin: "https://attacker.example", "Sec-Fetch-Site": "cross-site" },
    });
    expect(response.status).toBe(403);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("rejects an untrusted origin even when fetch metadata claims same-origin", async () => {
    const response = await createApp().request("https://endless-codex.com/api/v1/health", {
      method: "POST",
      headers: { Origin: "https://attacker.example", "Sec-Fetch-Site": "same-origin" },
    });
    expect(response.status).toBe(403);
  });

  it("allows trusted-origin requests to reach normal method handling", async () => {
    const response = await createApp().request("https://endless-codex.com/api/v1/health", {
      method: "POST",
      headers: { Origin: "https://endless-codex.com", "Sec-Fetch-Site": "same-origin" },
    });
    expect(response.status).toBe(405);
  });

  it("does not block safe GET requests based on Origin", async () => {
    const response = await createApp().request("https://endless-codex.com/api/v1/health", {
      headers: { Origin: "https://attacker.example" },
    });
    expect(response.status).toBe(200);
  });
});
