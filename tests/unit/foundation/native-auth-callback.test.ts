import { URL } from "node:url";
import { describe, expect, it } from "vitest";
import { isNativeRedirectUri, parseNativeAuthCallback } from "@/shared/auth/native-callback";

describe("native sign-in callback", () => {
  const code = "f".repeat(64);
  const state = "a".repeat(64);
  const redirectUri = "http://127.0.0.1:47635/auth/callback";
  const issuer = "https://endless-codex.com";
  const expected = { redirectUri, issuer, state };
  const parseUrl = (raw: string) => new URL(raw);
  const query = new URLSearchParams({ code, state, iss: issuer }).toString();

  it("requires the exact state, issuer, loopback port, and registered callback", () => {
    expect(parseNativeAuthCallback(redirectUri + "?" + query, expected, parseUrl)).toEqual({
      code,
    });
    for (const wrong of [
      "http://127.0.0.1:47636/auth/callback?" + query,
      "http://localhost:47635/auth/callback?" + query,
      redirectUri + "/?" + query,
      redirectUri + "?" + query.replace(state, "b".repeat(64)),
      redirectUri + "?" + query.replace("endless-codex.com", "example.test"),
      redirectUri + "?" + query + "&state=" + state,
      redirectUri + "?" + query + "#",
      redirectUri + "?" + query.replace("code=", "access_token="),
    ])
      expect(parseNativeAuthCallback(wrong, expected, parseUrl)).toBeNull();
  });

  it("supports explicit HTTPS or literal loopback receivers", () => {
    expect(isNativeRedirectUri("https://endless-codex.com/auth/native/callback", parseUrl)).toBe(
      true,
    );
    expect(isNativeRedirectUri("http://[::1]:42100/auth/callback", parseUrl)).toBe(true);
    expect(isNativeRedirectUri("http://endless-codex.com/auth/native/callback", parseUrl)).toBe(
      false,
    );
    expect(isNativeRedirectUri("http://127.0.0.1/auth/callback", parseUrl)).toBe(false);
    expect(isNativeRedirectUri(redirectUri + "?next=evil", parseUrl)).toBe(false);
  });
});
