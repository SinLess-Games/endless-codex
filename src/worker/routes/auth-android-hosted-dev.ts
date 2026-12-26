import { nativeCampaignSyncRequestSchema } from "@/shared/schemas/campaign-sync";
import { createHostedDevAccountStore } from "@/worker/database/hosted-dev-account";
import { createAuthNativeSessionStore } from "@/worker/database/auth-native-sessions";
import {
  accountPreferencePatchSchema,
  type AccountPreferences,
} from "@/shared/schemas/account-profile";
import { z } from "zod";
import {
  nativeDevAndroidIssuer,
  nativeDevAndroidReceiver,
} from "@/shared/auth/native-client-registry";
import { SUPPORTED_TAURI_ORIGINS } from "@/shared/constants/application";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthNativeGrantStore } from "@/worker/database/auth-native-grants";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { verifyDevAccessAssertion } from "@/worker/lib/auth/access-assertion";
import {
  createNativeAuthorization,
  nativeAuthorizeRequest,
} from "@/worker/lib/auth/native-authorization";
import { hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import { browserSessionCsrf, verifyBrowserSessionCsrf } from "@/worker/lib/auth/session-csrf";

const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
};
const empty = (status: number) => new Response(null, { status, headers });
const exactClient = "endless-codex-android";
const desktopClient = "endless-codex-desktop";
const purpose = "native-sign-in";
const requestShape = z.strictObject({
  clientId: z.enum([exactClient, desktopClient]),
  redirectUri: z.string().max(512),
  code: z.string().regex(/^[a-f0-9]{64}$/),
  verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
});
const h = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function handleHostedDevAndroid(
  action: "authorize" | "exchange" | "capabilities" | "preferences",
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  const url = new URL(request.url);
  const vars = env as unknown as Record<string, unknown>;
  if (
    environment !== "development" ||
    url.origin !== nativeDevAndroidIssuer ||
    vars.AUTH_ANDROID_HOSTED_DEV_ENABLED !== "true" ||
    !env.DB
  )
    return empty(404);
  if (action === "preferences") return handleDevNativePreferences(request, env, vars);
  if (action === "capabilities")
    return request.method === "GET" && !url.search
      ? Response.json({ android: true }, { headers })
      : empty(405);

  try {
    const devSync = vars.AUTH_NATIVE_HOSTED_SYNC_ENABLED === "true";
    const now = new Date();
    const sessions = createAuthWebSessionStore(env.DB);
    const svc = createNativeAuthorization(
      createAuthNativeGrantStore(env.DB),
      async (token, when) => !!(await sessions.findActive(token, when)),
      nativeDevAndroidIssuer,
    );
    const origin = request.headers.get("Origin");
    const mime = request.headers.get("Content-Type")?.split(";")[0];
    if (action === "exchange") {
      if (request.method !== "POST") return empty(405);
      if (!SUPPORTED_TAURI_ORIGINS.some((value) => value === origin)) return empty(403);
      if (url.search || mime !== "application/json") return empty(400);
      const parsed = requestShape.safeParse(await request.json().catch(() => null));
      if (
        !parsed.success ||
        (parsed.data.clientId === exactClient &&
          parsed.data.redirectUri !== nativeDevAndroidReceiver) ||
        (parsed.data.clientId === desktopClient && !devSync)
      )
        return empty(400);
      const tokens = await svc.redeem(parsed.data, now);
      return tokens ? Response.json(tokens, { headers }) : empty(401);
    }
    if (request.method !== "GET" && request.method !== "POST") return empty(405);
    const attempt = nativeAuthorizeRequest(url.searchParams, true);
    if (!attempt || (attempt.binding.clientId === desktopClient && !devSync)) return empty(400);
    const platform = attempt.binding.clientId === desktopClient ? "desktop" : "Android";
    const receiverOrigin = new URL(attempt.binding.redirectUri).origin;
    const assertion = request.headers.get("Cf-Access-Jwt-Assertion") ?? "";
    const subject = await verifyDevAccessAssertion(assertion, Math.floor(now.getTime() / 1000));
    if (!subject) return empty(401);
    const scopedProof = await hashOpaqueAuthToken(assertion + "|" + url.search);
    if (request.method === "GET") {
      const csrf = await browserSessionCsrf(scopedProof, purpose);
      if (!csrf) return empty(401);
      return new Response(
        '<!doctype html><html lang="en"><meta charset="utf-8"><title>Endless Codex development sign-in</title>' +
          ("<h1>Confirm " +
            platform +
            " developer sign-in</h1><p>This creates a synthetic development session only.</p>") +
          '<form method="post" action="' +
          h(url.pathname + url.search) +
          '"><input type="hidden" name="csrf" value="' +
          csrf +
          '"><button type="submit">Continue to Endless Codex</button></form></html>',
        {
          headers: {
            ...headers,
            "Referrer-Policy": "same-origin",
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy":
              "default-src 'none'; form-action 'self' " +
              receiverOrigin +
              "; frame-ancestors 'none'; base-uri 'none'",
          },
        },
      );
    }
    if (origin !== nativeDevAndroidIssuer || mime !== "application/x-www-form-urlencoded")
      return empty(403);
    const form = new URLSearchParams(await request.text());
    if (
      form.size !== 1 ||
      !(await verifyBrowserSessionCsrf(scopedProof, form.get("csrf"), purpose))
    )
      return empty(403);

    // No customer identity, credentials, permissions or MFA state are imported.
    // Each verified Access subject gets its own synthetic player account.
    const id = await createHostedDevAccountStore(env.DB).prepare(subject, now);
    const internal = await sessions.create(id, now, new Date(now.getTime() + 180_000));
    const callback = await svc.authorizeConfirmedBrowser(url.searchParams, internal.token, now);
    return callback
      ? new Response(null, { status: 303, headers: { ...headers, Location: callback } })
      : empty(401);
  } catch {
    return empty(503);
  }
}

const hostedCampaignOperation = z.strictObject({
  clientId: nativeCampaignSyncRequestSchema.shape.clientId,
  campaignSync: nativeCampaignSyncRequestSchema.shape.request,
});
const nativePreferences = z.strictObject({
  clientId: z.enum(["endless-codex-desktop", "endless-codex-android"]),
  patch: accountPreferencePatchSchema.optional(),
});

// Installed dev clients validate the original response strictly. The newer
// presentation fields remain in the account record, but are not sent on this
// legacy hosted native API until a versioned client contract is available.
export function hostedNativePreferenceResponse(value: AccountPreferences) {
  return {
    highContrast: value.highContrast,
    reducedMotion: value.reducedMotion,
    lowStimulation: value.lowStimulation,
    textScale: value.textScale,
    readingWidth: value.readingWidth,
    readingSpacing: value.readingSpacing,
    preferCaptions: value.preferCaptions,
  };
}

async function handleDevNativePreferences(
  request: Request,
  env: Env,
  vars: Record<string, unknown>,
) {
  if (vars.AUTH_NATIVE_HOSTED_SYNC_ENABLED !== "true") return empty(404);
  if (request.method !== "POST") return empty(405);
  if (!SUPPORTED_TAURI_ORIGINS.some((origin) => origin === request.headers.get("Origin")))
    return empty(403);
  if (
    new URL(request.url).search ||
    request.headers.get("Content-Type")?.split(";")[0] !== "application/json"
  )
    return empty(400);
  const token = request.headers.get("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!token) return empty(401);
  try {
    const payload: unknown = await request.json().catch(() => null);
    const pilot = hostedCampaignOperation.safeParse(payload);
    if (pilot.success) {
      if (vars.AUTH_NATIVE_HOSTED_CAMPAIGN_SYNC_ENABLED !== "true") return empty(404);
      if (request.headers.has("Cookie")) return empty(401);
      const data = await createAuthNativeSessionStore(env.DB).campaignSync(
        token,
        pilot.data.clientId,
        pilot.data.campaignSync,
        new Date(),
        "hosted-synthetic",
      );
      return data ? Response.json(data, { headers }) : empty(404);
    }
    const parsed = nativePreferences.safeParse(payload);
    if (!parsed.success) return empty(400);
    const { clientId, patch } = parsed.data;
    const store = createAuthNativeSessionStore(env.DB);
    const now = new Date();
    const session = await store.findActive(token, clientId, now);
    if (!session?.userId.startsWith("android-dev-")) return empty(401);
    const data = patch
      ? await store.updatePreferences(token, clientId, patch, now)
      : await store.readPreferences(token, clientId, now);
    return data ? Response.json(hostedNativePreferenceResponse(data), { headers }) : empty(401);
  } catch {
    return empty(503);
  }
}

export async function hostedDevWebPreferences(
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  const vars = env as unknown as Record<string, unknown>;
  const url = new URL(request.url);
  if (
    environment !== "development" ||
    url.origin !== nativeDevAndroidIssuer ||
    vars.AUTH_NATIVE_HOSTED_SYNC_ENABLED !== "true" ||
    !env.DB ||
    url.search
  )
    return empty(404);
  if (request.method !== "GET" && request.method !== "POST") return empty(405);
  try {
    const now = new Date();
    const assertion = request.headers.get("Cf-Access-Jwt-Assertion") ?? "";
    const subject = await verifyDevAccessAssertion(assertion, Math.floor(now.getTime() / 1000));
    if (!subject) return empty(401);
    const proof = await hashOpaqueAuthToken(assertion + "|hosted-dev-preferences");
    const store = createHostedDevAccountStore(env.DB);
    if (request.method === "POST") {
      if (
        request.headers.get("Origin") !== nativeDevAndroidIssuer ||
        request.headers.get("Content-Type")?.split(";")[0] !== "application/json" ||
        !(await verifyBrowserSessionCsrf(proof, request.headers.get("X-CSRF-Token"), purpose))
      )
        return empty(403);
      const patch = accountPreferencePatchSchema.safeParse(await request.json().catch(() => null));
      if (!patch.success) return empty(400);
      await store.prepare(subject, now);
      const settings = await store.update(subject, patch.data);
      return settings
        ? Response.json(
            { settings, csrfToken: await browserSessionCsrf(proof, purpose) },
            { headers },
          )
        : empty(404);
    }
    return Response.json(
      { settings: await store.read(subject), csrfToken: await browserSessionCsrf(proof, purpose) },
      { headers },
    );
  } catch {
    return empty(503);
  }
}

export function hostedDevAndroidAssetLinks(request: Request, env: Env) {
  const url = new URL(request.url);
  const vars = env as unknown as Record<string, unknown>;
  if (
    vars.APP_ENV !== "development" ||
    url.origin !== nativeDevAndroidIssuer ||
    vars.AUTH_ANDROID_HOSTED_DEV_ENABLED !== "true" ||
    url.search ||
    request.method !== "GET"
  )
    return empty(404);
  return Response.json(
    [
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "com.sinlessgames.endlesscodex.authsmoke",
          sha256_cert_fingerprints: [
            "52:61:45:9E:CE:0A:62:3B:1C:B8:42:27:98:BA:F0:12:0D:E8:48:53:A3:E8:95:A2:82:7D:E4:A1:FD:C3:4C:46",
          ],
        },
      },
    ],
    { headers },
  );
}
