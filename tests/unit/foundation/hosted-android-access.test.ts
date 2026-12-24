import { defaultAccountPreferences } from "@/shared/schemas/account-profile";
import { createApp } from "@/worker/app";
import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  hostedNativePreferenceResponse,
  handleHostedDevAndroid,
} from "@/worker/routes/auth-android-hosted-dev";
import { verifyDevAccessAssertion } from "@/worker/lib/auth/access-assertion";
import { hostedAuthPreviewStatus } from "@/worker/routes/auth-hosted-dev-preview";
import { accountNavigationStatus } from "@/worker/routes/auth-account-navigation";
import { nativeAuthorizeRequest } from "@/worker/lib/auth/native-authorization";
import { nativeDevAndroidReceiver } from "@/shared/auth/native-client-registry";

const at = 1_800_000_000;
const iss = "https://sinless-industries.cloudflareaccess.com";
const aud = "cec8fa166596dad25bbca90abaf317024ec5eeb29ee90563d7d99e88abf0def4";
const enc = (x: unknown) => Buffer.from(JSON.stringify(x)).toString("base64url");
const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...keys.publicKey.export({ format: "jwk" }), kid: "fixture" };
const getKeys = vi.fn<typeof fetch>(async () => Response.json({ keys: [jwk] }));
const claim = {
  iss,
  aud: [aud],
  sub: "synthetic-access-subject",
  type: "app",
  email: "example@example.test",
  exp: at + 60,
  iat: at - 5,
};
function makeJwt(overrides: Partial<typeof claim> = {}) {
  const data = enc({ alg: "RS256", kid: "fixture" }) + "." + enc({ ...claim, ...overrides });
  return data + "." + sign("RSA-SHA256", Buffer.from(data), keys.privateKey).toString("base64url");
}

describe("hosted Android development gates", () => {
  it("serves association JSON on the actual non-API dev route only", async () => {
    const app = createApp();
    const dev = {
      APP_ENV: "development",
      AUTH_ANDROID_HOSTED_DEV_ENABLED: "true",
    } as unknown as Env;
    const asset = "/.well-known/assetlinks.json";
    const response = await app.request("https://dev.endless-codex.com" + asset, {}, dev);
    expect(response.status).toBe(200);
    expect((await response.json())[0].target.package_name).toBe(
      "com.sinlessgames.endlesscodex.authsmoke",
    );
    expect((await app.request("https://endless-codex.com" + asset, {}, dev)).status).toBe(404);
  });

  it("verifies a signed Access assertion for the pinned application", async () => {
    expect(await verifyDevAccessAssertion(makeJwt(), at, getKeys)).toBe(claim.sub);
    expect(getKeys.mock.calls[0][0]).toBe(iss + "/cdn-cgi/access/certs");
    expect(getKeys.mock.calls[0][1]?.redirect).toBe("manual");
  });
  it("rejects an upstream signing-key redirect without following it", async () => {
    const redirected = vi.fn<typeof fetch>(
      async () =>
        new Response(null, { status: 302, headers: { Location: "https://example.test/keys" } }),
    );
    expect(await verifyDevAccessAssertion(makeJwt(), at, redirected)).toBeNull();
    expect(redirected).toHaveBeenCalledTimes(1);
    expect(redirected.mock.calls[0][1]?.redirect).toBe("manual");
  });
  it("denies wrong audience, issuer, expiry, and tampered signature", async () => {
    const [h, p] = makeJwt().split(".");
    for (const jwt of [
      makeJwt({ aud: ["elsewhere"] }),
      makeJwt({ iss: "https://example.test" }),
      makeJwt({ exp: at }),
      h + "." + p + "." + "a".repeat(50),
    ])
      expect(await verifyDevAccessAssertion(jwt, at, getKeys)).toBeNull();
  });
  it("accepts the hosted dev callback only in the explicit dev mode", () => {
    const q = new URLSearchParams({
      client_id: "endless-codex-android",
      redirect_uri: nativeDevAndroidReceiver,
      response_type: "code",
      code_challenge: "A".repeat(43),
      code_challenge_method: "S256",
      state: "b".repeat(64),
    });
    expect(nativeAuthorizeRequest(q)).toBeNull();
    expect(nativeAuthorizeRequest(q, true)?.binding.redirectUri).toBe(nativeDevAndroidReceiver);
  });
  it("keeps the capability disabled in production and without the dev toggle", async () => {
    const db = {} as D1Database;
    const req = new Request("https://dev.endless-codex.com/api/v1/auth/native/capabilities");
    const enabled = { DB: db, AUTH_ANDROID_HOSTED_DEV_ENABLED: "true" } as unknown as Env;
    expect((await handleHostedDevAndroid("capabilities", req, enabled, "production")).status).toBe(
      404,
    );
    expect(
      (await handleHostedDevAndroid("capabilities", req, { DB: db } as Env, "development")).status,
    ).toBe(404);
    expect(
      await (await handleHostedDevAndroid("capabilities", req, enabled, "development")).json(),
    ).toEqual({ android: true });
  });
});

it("preserves the hosted preference shape expected by installed native builds", () => {
  expect(
    hostedNativePreferenceResponse({
      ...defaultAccountPreferences,
      displayLanguage: "es",
      regionalFormat: "es-ES",
    }),
  ).toEqual({
    highContrast: false,
    reducedMotion: false,
    lowStimulation: false,
    textScale: 100,
    readingWidth: "standard",
    readingSpacing: "standard",
    preferCaptions: true,
  });
});

describe("hosted account preview availability", () => {
  it("requires a verified development Access assertion before advertising the UI", async () => {
    const current = Math.floor(Date.now() / 1000);
    const token = makeJwt({ exp: current + 60, iat: current - 5 });
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(getKeys);
    try {
      const env = {
        DB: {},
        AUTH_OAUTH_PREVIEW_ORIGIN: "https://dev.endless-codex.com",
        AUTH_HOSTED_DEV_PREVIEW_ENABLED: "true",
      } as unknown as Env;
      const url = "https://dev.endless-codex.com/api/v1/auth/hosted-preview";
      const signed = new Request(url, { headers: { "Cf-Access-Jwt-Assertion": token } });
      const response = await hostedAuthPreviewStatus(signed, env, "development");
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(await response.json()).toEqual({ enabled: true });
      expect(
        await (
          await hostedAuthPreviewStatus(
            signed,
            { ...env, AUTH_PRODUCT_ROUTES_ENABLED: "true" } as Env,
            "development",
          )
        ).json(),
      ).toEqual({ enabled: true, authorization: true });
      expect((await hostedAuthPreviewStatus(new Request(url), env, "development")).status).toBe(
        404,
      );
      expect((await hostedAuthPreviewStatus(signed, env, "production")).status).toBe(404);
      expect(
        (
          await hostedAuthPreviewStatus(
            signed,
            { ...env, AUTH_HOSTED_DEV_PREVIEW_ENABLED: "false" } as Env,
            "development",
          )
        ).status,
      ).toBe(404);
      expect(
        (
          await hostedAuthPreviewStatus(
            new Request(url, { headers: { "Cf-Access-Jwt-Assertion": "invalid" } }),
            env,
            "development",
          )
        ).status,
      ).toBe(404);
    } finally {
      fetch.mockRestore();
    }
  });
});

describe("account navigation status", () => {
  it("fails closed without the correct development origin, Access proof, or environment", async () => {
    const url = "https://dev.endless-codex.com/api/v1/auth/account-navigation";
    const env = {
      DB: {},
      AUTH_OAUTH_PREVIEW_ORIGIN: "https://dev.endless-codex.com",
      AUTH_HOSTED_DEV_PREVIEW_ENABLED: "true",
    } as unknown as Env;
    expect((await accountNavigationStatus(new Request(url), env, "development")).status).toBe(404);
    expect((await accountNavigationStatus(new Request(url), env, "production")).status).toBe(404);
    expect(
      (await accountNavigationStatus(new Request(url, { method: "POST" }), env, "development"))
        .status,
    ).toBe(404);
  });
  it("reports an anonymous browser without exposing account information", async () => {
    const env = { DB: {}, AUTH_OAUTH_PREVIEW_ORIGIN: "http://localhost:5173" } as unknown as Env;
    const result = await accountNavigationStatus(
      new Request("http://localhost:5173/api/v1/auth/account-navigation"),
      env,
      "test",
    );
    expect(result.status).toBe(200);
    expect(result.headers.get("Cache-Control")).toBe("no-store");
    expect(await result.json()).toEqual({ signedIn: false, expiresAt: null });
  });
});
