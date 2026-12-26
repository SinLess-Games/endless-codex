import { oauthProviderCredentials } from "@/worker/lib/auth/oauth-provider-secrets";
import { z } from "zod";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import {
  connectionProviderFlags,
  createAuthConnectionStore,
  isConnectionProvider,
} from "@/worker/database/auth-connections";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";

export const AUTH_CONNECTIONS_CSRF = "/api/v1/auth/connections/csrf";
export const AUTH_CONNECTIONS_LIST = "/api/v1/auth/connections/list";
export const AUTH_CONNECTIONS_BEGIN = "/api/v1/auth/connections/begin";
export const AUTH_CONNECTIONS_UNLINK = "/api/v1/auth/connections/unlink";
export const AUTH_CONNECTIONS_COOKIE = "ec-link-intent";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const form = z.strictObject({
  provider: z.enum(["discord", "google", "github"]),
  password: z.string().max(1024),
});
const keyPattern = /^[A-Za-z0-9_-]{43}$/;
const secretBytes = (secret: string) =>
  Uint8Array.from(atob(secret.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0));
const response = (status: number) => new Response(null, { status, headers });
export const authConnectionCookie = (value: string, age: number, secure: boolean) =>
  AUTH_CONNECTIONS_COOKIE +
  "=" +
  value +
  "; Path=/api/v1/auth; Max-Age=" +
  age +
  "; HttpOnly; SameSite=Lax" +
  (secure ? "; Secure" : "");

export async function authConnectionsEnabled(env: Env) {
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (vars?.AUTH_ACCOUNT_LINKING_PREVIEW_ENABLED !== "true" || !env.DB) return false;
  return (
    (await env.DB.withSession("first-primary")
      .prepare(
        "SELECT enabled FROM feature_flag_changes WHERE key='authAccountLinking' ORDER BY revision DESC LIMIT 1",
      )
      .first<number>("enabled")) === 1
  );
}

export async function handleAuthConnectionsPreview(
  action: "csrf" | "list" | "begin" | "unlink",
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  if (environment !== "test" && environment !== "development") return response(404);
  const vars = env as unknown as Record<string, unknown> | undefined;
  const origin = await readAuthPreviewOrigin(
    request,
    vars?.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars?.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  const target = new URL(request.url);
  if (
    !origin ||
    target.origin !== origin ||
    !vars ||
    vars.AUTH_OAUTH_PREVIEW_ENABLED !== "true" ||
    !(await authConnectionsEnabled(env))
  )
    return response(404);
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  if (request.headers.get("Origin") !== origin) return response(403);
  if (
    target.search ||
    request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    return response(400);
  const token = readWebAuthCookie(request);
  const now = new Date();
  if (!token) return response(401);
  const session = await createAuthWebSessionStore(env.DB).findActive(token, now);
  if (!session) return response(401);
  if (action === "csrf")
    return Response.json(
      { csrfToken: await browserSessionCsrf(token, "connections") },
      { headers },
    );
  if (!(await verifyBrowserSessionCsrf(token, request.headers.get("X-CSRF-Token"), "connections")))
    return response(403);

  if (action === "list") {
    const body = z.strictObject({}).safeParse(await request.json().catch(() => null));
    if (!body.success) return response(400);
    const providers = await createAuthConnectionStore(env.DB).list(token, new Date());
    return Response.json({ providers }, { headers });
  }
  const parsed = form.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return response(400);
  const { provider, password } = parsed.data;
  if (!isConnectionProvider(provider)) return response(400);
  if (origin === "https://dev.endless-codex.com" && provider === "github") return response(404);
  if (action === "begin") {
    // A linking intent may take up to five minutes at the provider. Require
    // a session with that much time remaining instead of extending it.
    if (session.expiresAt.getTime() - now.getTime() < 300_000) return response(409);
    const credentials = await oauthProviderCredentials(vars, provider);
    const configured = await env.DB.withSession("first-primary")
      .prepare(
        "SELECT enabled FROM feature_flag_changes WHERE key=? ORDER BY revision DESC LIMIT 1",
      )
      .bind(connectionProviderFlags[provider])
      .first<number>("enabled");
    if (configured !== 1 || !credentials) return response(404);
  }

  const email = await env.DB.withSession("first-primary")
    .prepare("SELECT email FROM auth_identities WHERE user_id=? AND email_verified_at IS NOT NULL")
    .bind(session.userId)
    .first<string>("email");
  if (!email) return response(401);
  const admission = vars.AUTH_ADMISSION_KEY;
  if (typeof admission !== "string" || !keyPattern.test(admission)) return response(503);
  const key = await crypto.subtle.importKey(
    "raw",
    secretBytes(admission),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  if (!(await createAuthAdmissionStore(env.DB, key).consume("password", email, now)))
    return new Response(null, { status: 429, headers: { ...headers, "Retry-After": "600" } });
  const proof = await createAuthCredentialStore(env.DB).verifyFirstFactor(email, password);
  if (!proof || proof.userId !== session.userId) return response(401);

  if (action === "unlink") {
    const encryption = vars.AUTH_TOTP_PREVIEW_KEY;
    if (
      vars.AUTH_MFA_PREVIEW_ENABLED !== "true" ||
      typeof encryption !== "string" ||
      !keyPattern.test(encryption) ||
      encryption === admission
    )
      return response(409);
    try {
      const fallbackKey = await crypto.subtle.importKey(
        "raw",
        secretBytes(encryption),
        "AES-GCM",
        false,
        ["decrypt"],
      );
      const removed = await createAuthConnectionStore(env.DB).unlink(
        proof,
        token,
        provider,
        fallbackKey,
        new Date(),
        request.signal,
      );
      return response(removed ? 204 : 409);
    } catch {
      return response(503);
    }
  }
  const intent = await createAuthConnectionStore(env.DB).begin(proof, token, provider, now);
  if (!intent) return response(401);
  return Response.json(
    { provider, continuePath: "/api/v1/auth/signin/" + provider },
    {
      status: 202,
      headers: {
        ...headers,
        "Set-Cookie": authConnectionCookie(intent, 300, target.protocol === "https:"),
      },
    },
  );
}
