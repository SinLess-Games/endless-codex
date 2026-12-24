import { describe, expect, it } from "vitest";
import { oauthCallbackFailure } from "@/worker/lib/auth/oauth-callback-failure";

describe("OAuth callback error categories", () => {
  it("returns only fixed categories and never provider data", () => {
    expect(oauthCallbackFailure(null)).toBeNull();
    expect(
      oauthCallbackFailure({ cause: { err: { error: "invalid_client", secret: "sensitive" } } }),
    ).toBe("provider-credentials");
    expect(oauthCallbackFailure({ cause: { err: { error: "unauthorized_client" } } })).toBe(
      "provider-credentials",
    );
    expect(oauthCallbackFailure({ cause: { err: { error: "invalid_grant" } } })).toBe(
      "provider-grant",
    );
    expect(oauthCallbackFailure({ type: "InvalidCheck" })).toBe("provider-session");
    expect(oauthCallbackFailure({ type: "OAuthCallbackError" })).toBe("provider-denied");
    expect(oauthCallbackFailure({ cause: { err: { error: "arbitrary-provider-data" } } })).toBe(
      "provider-error",
    );
    expect(oauthCallbackFailure({ cause: { err: "arbitrary-provider-data" } })).toBe(
      "provider-error",
    );
  });
});
