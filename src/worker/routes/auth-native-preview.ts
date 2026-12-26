import { nativeCampaignSyncRequestSchema } from "@/shared/schemas/campaign-sync";
import { accountPreferencePatchSchema } from "@/shared/schemas/account-profile";
import { createAuthNativeSessionStore } from "@/worker/database/auth-native-sessions";
import { SUPPORTED_TAURI_ORIGINS } from "@/shared/constants/application";
import { z } from "zod";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthNativeGrantStore } from "@/worker/database/auth-native-grants";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import {
  createNativeAuthorization,
  nativeAuthorizeRequest,
} from "@/worker/lib/auth/native-authorization";
import { readLoopbackAuthOrigin } from "@/worker/lib/auth/preview-origin";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";

export const NATIVE_AUTH_PREVIEW = "/api/v1/auth/native";
export const nativeAuthPreviewActions = [
  "authorize",
  "exchange",
  "capabilities",
  "preferences",
  "campaign-sync",
] as const;
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy":
    "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  "X-Content-Type-Options": "nosniff",
};
const empty = (status: number) => new Response(null, { status, headers });
const purpose = "native-sign-in";
const desktopClient = "endless-codex-desktop";
const androidClient = "endless-codex-android";
const exchangeSchema = z.strictObject({
  clientId: z.enum([desktopClient, androidClient]),
  redirectUri: z.string().max(512),
  code: z.string().regex(/^[a-f0-9]{64}$/),
  verifier: z.string().regex(/^[A-Za-z0-9._~-]{43,128}$/),
});
const preferencesSchema = z.strictObject({
  clientId: z.enum([desktopClient, androidClient]),
  patch: accountPreferencePatchSchema.optional(),
});
const escapeAttribute = (value: string) =>
  value.replace(
    /[&"<>]/g,
    (character) =>
      (({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" }) as Record<string, string>)[
        character
      ] ?? character,
  );

export async function handleNativeAuthPreview(
  action: (typeof nativeAuthPreviewActions)[number],
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  if (environment !== "development" && environment !== "test") return empty(404);
  const vars = env as unknown as Record<string, unknown> | undefined;
  const origin = readLoopbackAuthOrigin(vars?.AUTH_OAUTH_PREVIEW_ORIGIN);
  const url = new URL(request.url);
  if (
    vars?.AUTH_NATIVE_SIGN_IN_PREVIEW_ENABLED !== "true" ||
    !origin ||
    url.origin !== origin ||
    !env.DB
  )
    return empty(404);
  // The emulator fixture is a synthetic, loopback-only Worker, never a hosted preview.
  const emulator =
    environment === "test" &&
    origin === "http://localhost:4173" &&
    vars.AUTH_ANDROID_EMULATOR_PREVIEW_ENABLED === "true";
  if (action === "capabilities") {
    return emulator && request.method === "GET"
      ? Response.json({ android: true }, { headers })
      : empty(404);
  }
  const post = request.method === "POST";
  if (!post && (action !== "authorize" || request.method !== "GET")) return empty(405);
  const requestOrigin = request.headers.get("Origin");
  const appExchange =
    emulator &&
    (action === "exchange" || action === "preferences" || action === "campaign-sync") &&
    SUPPORTED_TAURI_ORIGINS.some((value) => value === requestOrigin);
  if (post && requestOrigin !== origin && !appExchange) return empty(403);

  try {
    const enabled = await env.DB.withSession("first-primary")
      .prepare(
        "SELECT enabled FROM feature_flag_changes WHERE key = 'authEmailPassword' ORDER BY revision DESC LIMIT 1",
      )
      .first<number>("enabled");
    if (enabled !== 1) return empty(404);

    const webSessions = createAuthWebSessionStore(env.DB);
    const authority = createNativeAuthorization(
      createAuthNativeGrantStore(env.DB),
      async (token, now) => !!(await webSessions.findActive(token, now)),
      origin,
    );
    const type = request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase();

    if (action === "campaign-sync") {
      if (
        vars.AUTH_NATIVE_CAMPAIGN_SYNC_LOCAL_ENABLED !== "true" ||
        vars.AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED !== "true"
      )
        return empty(404);
      if (type !== "application/json" || url.search) return empty(400);
      const auth = request.headers.get("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/);
      if (!auth || request.headers.has("Cookie")) return empty(401);
      const parsed = nativeCampaignSyncRequestSchema.safeParse(
        await request.json().catch(() => null),
      );
      if (!parsed.success) return empty(400);
      if (parsed.data.clientId === androidClient && !emulator) return empty(404);
      const result = await createAuthNativeSessionStore(env.DB).campaignSync(
        auth[1],
        parsed.data.clientId,
        parsed.data.request,
        new Date(),
      );
      return result ? Response.json(result, { headers }) : empty(404);
    }
    if (action === "preferences") {
      if (type !== "application/json" || url.search) return empty(400);
      const auth = request.headers.get("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/);
      if (!auth) return empty(401);
      const parsed = preferencesSchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success) return empty(400);
      const { clientId, patch } = parsed.data;
      if (clientId === androidClient && !emulator) return empty(404);
      const store = createAuthNativeSessionStore(env.DB);
      const now = new Date();
      const result = patch
        ? await store.updatePreferences(auth[1], clientId, patch, now)
        : await store.readPreferences(auth[1], clientId, now);
      return result ? Response.json(result, { headers }) : empty(401);
    }
    if (action === "exchange") {
      if (type !== "application/json" || url.search) return empty(400);
      const parsed = exchangeSchema.safeParse(await request.json().catch(() => null));
      if (!parsed.success || (parsed.data.clientId === androidClient && !emulator))
        return empty(400);
      const result = await authority.redeem(parsed.data, new Date());
      return result ? Response.json(result, { headers }) : empty(401);
    }

    const query = url.searchParams;
    const parsed = nativeAuthorizeRequest(query);
    if (!parsed || (parsed.binding.clientId === androidClient && !emulator)) return empty(400);
    const android = parsed.binding.clientId === androidClient;
    const token = readWebAuthCookie(request);
    if (!token || !(await webSessions.findActive(token, new Date()))) {
      return new Response(
        '<!doctype html><title>Desktop sign-in</title><h1>Sign in first</h1><p>Sign in to Endless Codex in this browser, then return to this tab and reload.</p><a href="/" target="_blank" rel="noopener noreferrer">Open Endless Codex</a>',
        { status: 401, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } },
      );
    }
    if (post) {
      if (type !== "application/x-www-form-urlencoded") return empty(400);
      const form = new URLSearchParams(await request.text());
      if (form.size !== 1 || !(await verifyBrowserSessionCsrf(token, form.get("csrf"), purpose)))
        return empty(403);
      const redirect = await authority.authorizeConfirmedBrowser(query, token, new Date());
      if (android && redirect) {
        // Test transport only: never navigate the emulator to the real HTTPS domain.
        // The smoke harness delivers the resulting URI as an explicit Android intent.
        return new Response("Test callback generated.", {
          headers: { ...headers, "X-Android-Emulator-Callback": redirect },
        });
      }
      return redirect
        ? new Response(null, { status: 303, headers: { ...headers, Location: redirect } })
        : empty(401);
    }

    const csrf = await browserSessionCsrf(token, purpose);
    if (!csrf) return empty(401);
    const page =
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      "<title>Confirm desktop sign-in</title><main><h1>Connect the Endless Codex desktop app</h1>" +
      "<p>Only continue if you started sign-in from the desktop app on this computer.</p>" +
      '<form method="post" action="' +
      escapeAttribute(url.pathname + url.search) +
      '">' +
      '<input type="hidden" name="csrf" value="' +
      csrf +
      '"><button type="submit">Continue to desktop app</button></form></main></html>';
    const receiver = new URL(parsed.binding.redirectUri).origin;
    return new Response(page, {
      headers: {
        ...headers,
        // Preserve Origin for same-origin form posts; never send referrers
        // to the browser's separate loopback receiver.
        "Referrer-Policy": "same-origin",
        "Content-Security-Policy":
          "default-src 'none'; form-action 'self' " +
          receiver +
          "; frame-ancestors 'none'; base-uri 'none'",
        "Content-Type": "text/html; charset=utf-8",
      },
    });
  } catch {
    return empty(503);
  }
}
