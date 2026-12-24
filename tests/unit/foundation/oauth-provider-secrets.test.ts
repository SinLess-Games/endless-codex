import { describe, expect, it } from "vitest";
import { oauthProviderCredentials } from "@/worker/lib/auth/oauth-provider-secrets";

describe("OAuth provider Secrets Store bindings", () => {
  it("reads strings and async binding values without mixing providers", async () => {
    expect(
      await oauthProviderCredentials(
        { AUTH_DISCORD_ID: "local-client", AUTH_DISCORD_SECRET: "local-secret" },
        "discord",
      ),
    ).toEqual({ clientId: "local-client", clientSecret: "local-secret" });
    expect(
      await oauthProviderCredentials(
        {
          AUTH_GOOGLE_ID: { get: async () => "test-id" },
          AUTH_GOOGLE_SECRET: { get: async () => "test-secret" },
        },
        "google",
      ),
    ).toEqual({ clientId: "test-id", clientSecret: "test-secret" });
    expect(
      await oauthProviderCredentials(
        { AUTH_GOOGLE_ID: "test-id", AUTH_DISCORD_SECRET: "wrong-provider" },
        "google",
      ),
    ).toBeNull();
  });
  it("fails closed on missing, blank or inaccessible bindings", async () => {
    for (const value of [
      undefined,
      {},
      42,
      " ",
      { get: async () => null },
      {
        get: async () => {
          throw Error("unavailable");
        },
      },
    ])
      expect(
        await oauthProviderCredentials(
          { AUTH_GOOGLE_ID: "test-id", AUTH_GOOGLE_SECRET: value },
          "google",
        ),
      ).toBeNull();
  });
});
