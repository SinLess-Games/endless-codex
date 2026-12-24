import { z } from "zod";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { createAuthPasskeyStore } from "@/worker/database/auth-passkeys";
import { createAuthTotpChallengeStore } from "@/worker/database/auth-totp-challenges";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { createOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import {
  browserSessionCsrf,
  readUniqueAuthCookie,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";
import { mfaBrowserCookie } from "./auth-mfa-preview";

export const AUTH_PASSKEY_PREVIEW_BASE = "/api/v1/auth/passkey";
export const passkeyPreviewActions = [
  "csrf",
  "register",
  "stage",
  "activate",
  "request",
  "verify",
] as const;
type Action = (typeof passkeyPreviewActions)[number];
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const passkeyBody = z.strictObject({ challenge: z.string().length(43), credential: z.unknown() });
const passwordBody = z.strictObject({ password: z.string().max(1024) });
const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const enrollCookie = "ec-passkey-enroll";
const authCookie = "ec-passkey-auth";
const response = (status: number) => new Response(null, { status, headers });
const decode = (input: string) =>
  Uint8Array.from(atob(input.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0));
const cookie = (name: string, token: string, age: number, secure: boolean) =>
  name +
  "=" +
  token +
  "; Path=" +
  AUTH_PASSKEY_PREVIEW_BASE +
  "; Max-Age=" +
  age +
  "; HttpOnly; SameSite=Strict" +
  (secure ? "; Secure" : "");

export async function handlePasskeyPreview(
  action: Action,
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  if (environment !== "development" && environment !== "test") return response(404);
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (vars?.AUTH_PASSKEY_PREVIEW_ENABLED !== "true" || vars.AUTH_MFA_PREVIEW_ENABLED !== "true")
    return response(404);
  const url = new URL(request.url);
  const origin = await readAuthPreviewOrigin(
    request,
    vars.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  if (!origin || url.origin !== origin || !env.DB) return response(404);
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  if (request.headers.get("Origin") !== origin) return response(403);
  if (
    url.search ||
    request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    return response(400);
  const db = env.DB.withSession("first-primary");
  for (const key of ["authPasskey", "authEmailPassword"]) {
    const flag = await db
      .prepare(
        "SELECT enabled FROM feature_flag_changes WHERE key=? ORDER BY revision DESC LIMIT 1",
      )
      .bind(key)
      .first<number>("enabled");
    if (flag !== 1) return response(404);
  }
  const secure = url.protocol === "https:";
  const target = { origin, rpId: url.hostname };
  const now = new Date();
  const passkeys = createAuthPasskeyStore(env.DB);
  try {
    const raw: unknown = await request.json().catch(() => null);
    if (action === "request") {
      const binding = createOpaqueAuthToken();
      const challenge = await passkeys.beginAuthentication(binding, target, now);
      return Response.json(
        { challenge },
        { headers: { ...headers, "Set-Cookie": cookie(authCookie, binding, 120, secure) } },
      );
    }
    if (action === "verify") {
      const binding = readUniqueAuthCookie(request, authCookie);
      const body = passkeyBody.safeParse(raw);
      if (!binding || !body.success) return response(401);
      const verified = await passkeys.authenticate(
        body.data.challenge,
        binding,
        target,
        body.data.credential,
        now,
      );
      if (!verified) return response(401);
      // A passkey establishes a first factor in this preview. Never infer who
      // may skip MFA in the absence of production role policy.
      const credentialRevision = await db
        .prepare("SELECT revision FROM auth_password_credentials WHERE user_id=?")
        .bind(verified.userId)
        .first<number>("revision");
      if (!credentialRevision) return response(401);
      const browser = createOpaqueAuthToken();
      const pending = await createAuthTotpChallengeStore(env.DB, async () => null).begin(
        { userId: verified.userId, credentialRevision },
        browser,
        now,
      );
      if (!pending) return response(401);
      const issued = new Headers(headers);
      issued.append("Set-Cookie", cookie(authCookie, "", 0, secure));
      issued.append("Set-Cookie", mfaBrowserCookie(browser, 300, secure));
      return Response.json({ challenge: pending.token }, { status: 202, headers: issued });
    }
    const token = readWebAuthCookie(request);
    const session = token && (await createAuthWebSessionStore(env.DB).findActive(token, now));
    if (!token || !session) return response(401);
    if (action === "csrf")
      return Response.json({ csrfToken: await browserSessionCsrf(token, "passkeys") }, { headers });
    if (!(await verifyBrowserSessionCsrf(token, request.headers.get("X-CSRF-Token"), "passkeys")))
      return response(403);
    if (action === "register") {
      const password = passwordBody.safeParse(raw);
      if (!password.success) return response(400);
      const email = await db
        .prepare(
          "SELECT email FROM auth_identities WHERE user_id=? AND email_verified_at IS NOT NULL",
        )
        .bind(session.userId)
        .first<string>("email");
      if (!email) return response(401);
      const admission = vars.AUTH_ADMISSION_KEY;
      if (typeof admission !== "string" || !secretPattern.test(admission)) return response(503);
      const key = await crypto.subtle.importKey(
        "raw",
        decode(admission),
        { name: "HMAC", hash: "SHA-256" },
        false,
        ["sign"],
      );
      if (!(await createAuthAdmissionStore(env.DB, key).consume("password", email, now)))
        return response(401);
      const proof = await createAuthCredentialStore(env.DB).verifyFirstFactor(
        email,
        password.data.password,
      );
      if (!proof || proof.userId !== session.userId) return response(401);
      const binding = createOpaqueAuthToken();
      const ceremony = await passkeys.beginRegistration(
        {
          userId: proof.userId,
          sessionId: session.id,
          passwordRevision: proof.credentialRevision,
        },
        binding,
        target,
        now,
      );
      return ceremony
        ? Response.json(ceremony, {
            headers: { ...headers, "Set-Cookie": cookie(enrollCookie, binding, 240, secure) },
          })
        : response(401);
    }
    const binding = readUniqueAuthCookie(request, enrollCookie);
    const body = passkeyBody.safeParse(raw);
    if (!binding || !body.success) return response(401);
    const { challenge, credential } = body.data;
    if (action === "stage") {
      const staged = await passkeys.stageRegistration(
        challenge,
        binding,
        target,
        credential,
        now,
        session.id,
      );
      return staged ? Response.json(staged, { headers }) : response(401);
    }
    const activated = await passkeys.activate(
      challenge,
      binding,
      target,
      credential,
      now,
      session.id,
    );
    return activated
      ? new Response(null, {
          status: 204,
          headers: { ...headers, "Set-Cookie": cookie(enrollCookie, "", 0, secure) },
        })
      : response(401);
  } catch {
    return response(503);
  }
}
