import { describe, expect, it, vi } from "vitest";
import { discordFailureCategory, discordOAuthFetch } from "@/worker/lib/auth/discord-oauth-fetch";

describe("Discord OAuth failure isolation", () => {
  it("maps only bounded status categories", () => {
    expect(discordFailureCategory(null, 0)).toBe("discord-pre-exchange");
    expect(discordFailureCategory("token", 0)).toBe("discord-token-network");
    expect(discordFailureCategory("token", 200)).toBe("discord-token-invalid");
    for (const status of [400, 401, 403, 429])
      expect(discordFailureCategory("profile", status)).toBe("discord-profile-" + status);
    expect(discordFailureCategory("profile", 502)).toBe("discord-profile-unexpected");
  });
  it("records stages and status without modifying responses or following redirects", async () => {
    const note = vi.fn();
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockRejectedValueOnce(new Error("network"));
    const call = discordOAuthFetch(note, send);
    const url = "https://discord.com/api/oauth2/token";
    expect((await call(url, { method: "POST" })).status).toBe(403);
    expect((await call(new Request("https://discord.com/api/users/@me"))).status).toBe(200);
    await expect(call(url)).rejects.toThrow("network");
    await expect(call("https://example.test/api/oauth2/token")).rejects.toThrow("origin");
    await expect(call("https://discord.com/other")).rejects.toThrow("endpoint");
    expect(send).toHaveBeenCalledTimes(3);
    expect(send).toHaveBeenNthCalledWith(1, url, { method: "POST", redirect: "manual" });
    expect(note.mock.calls).toEqual([
      ["token", 0],
      ["token", 403],
      ["profile", 0],
      ["profile", 200],
      ["token", 0],
    ]);
  });
});
