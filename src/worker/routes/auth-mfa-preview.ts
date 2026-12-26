import { createAuthSecurityHistory } from "@/worker/database/auth-security-history";
import { verifyTurnstile, hostedAuthAdmission } from "@/worker/lib/auth/turnstile";
import { z } from "zod";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { createAuthTotpChallengeStore } from "@/worker/database/auth-totp-challenges";
import { normalizedAuthEmail } from "@/worker/lib/auth/email-identity";
import { authTokenPattern, createOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";

const path = "/api/v1/auth/mfa";
export const AUTH_MFA_PASSWORD_PATH = path + "/password";
export const AUTH_MFA_VERIFY_PATH = path + "/verify";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const browserName = "ec-mfa-browser";
const keyPattern = /^[a-zA-Z0-9_-]{43}$/;
const passwordForm = z.strictObject({ email: normalizedAuthEmail, password: z.string().max(1024) });
const factorForm = z.strictObject({
  challenge: z.string().regex(authTokenPattern),
  method: z.enum(["authenticator", "recoveryCode"]),
  code: z.string().max(35),
});
const secretBytes = (secret: string) =>
  Uint8Array.from(atob(secret.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0));
const response = (status: number) => new Response(null, { status, headers });

function readBinding(request: Request) {
  const values = (request.headers.get("Cookie") ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.startsWith(browserName + "="));
  return values.length === 1 ? values[0].slice(browserName.length + 1) : "";
}

export const mfaBrowserCookie = (value: string, age: number, secure: boolean) =>
  browserName +
  "=" +
  value +
  "; Path=" +
  path +
  "; Max-Age=" +
  age +
  "; HttpOnly; SameSite=Strict" +
  (secure ? "; Secure" : "");

function signedIn(session: { token: string; expiresAt: Date }, secure: boolean) {
  const sessionName = (secure ? "__Secure-" : "") + "authjs.session-token";
  const sent = new Headers(headers);
  sent.append("Set-Cookie", mfaBrowserCookie("", 0, secure));
  sent.append(
    "Set-Cookie",
    sessionName +
      "=" +
      session.token +
      "; Path=/; HttpOnly; SameSite=Lax; Expires=" +
      session.expiresAt.toUTCString() +
      (secure ? "; Secure" : ""),
  );
  return new Response(null, { status: 204, headers: sent });
}

export async function handleMfaPreview(
  action: "password" | "verify",
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (
    (environment !== "development" && environment !== "test") ||
    vars?.AUTH_MFA_PREVIEW_ENABLED !== "true"
  )
    return response(404);
  const origin = await readAuthPreviewOrigin(
    request,
    vars.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  const target = new URL(request.url);
  if (!origin || target.origin !== origin || !env.DB) return response(404);
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  if (request.headers.get("Origin") !== origin) return response(403);
  if (
    target.search ||
    request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    return response(400);
  const enabled = await env.DB.withSession("first-primary")
    .prepare(
      "SELECT enabled FROM feature_flag_changes WHERE key = 'authEmailPassword' ORDER BY revision DESC LIMIT 1",
    )
    .first<number>("enabled");
  if (enabled !== 1) return response(404);

  const admissionKey = vars.AUTH_ADMISSION_KEY;
  const encryptionKey = vars.AUTH_TOTP_PREVIEW_KEY;
  if (
    typeof admissionKey !== "string" ||
    !keyPattern.test(admissionKey) ||
    typeof encryptionKey !== "string" ||
    !keyPattern.test(encryptionKey) ||
    admissionKey === encryptionKey
  )
    return response(503);
  const now = new Date();
  const secure = target.protocol === "https:";
  try {
    const raw: unknown = await request.json().catch(() => null);
    const mac = await crypto.subtle.importKey(
      "raw",
      secretBytes(admissionKey),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const limiter = createAuthAdmissionStore(env.DB, mac);
    const challenges = createAuthTotpChallengeStore(env.DB, (version) =>
      version === 1
        ? crypto.subtle.importKey("raw", secretBytes(encryptionKey), { name: "AES-GCM" }, false, [
            "decrypt",
          ])
        : Promise.resolve(null),
    );
    if (action === "password") {
      const verified = await verifyTurnstile(vars, origin, "password-signin", raw);
      if (!verified.ok) return response(403);
      if (!(await hostedAuthAdmission(vars, origin, request, env.DB))) return response(401);
      const body = passwordForm.safeParse(verified.body);
      if (!body.success) return response(401);
      if (!(await limiter.consume("password", body.data.email, now))) {
        const id = await env.DB.withSession("first-primary")
          .prepare("SELECT user_id FROM auth_identities WHERE email=?")
          .bind(body.data.email)
          .first<string>("user_id");
        if (id) await createAuthSecurityHistory(env.DB).record(id, "locked-out", now);
        return response(401);
      }
      const proof = await createAuthCredentialStore(env.DB).verifyFirstFactor(
        body.data.email,
        body.data.password,
      );
      if (!proof) {
        const id = await env.DB.withSession("first-primary")
          .prepare("SELECT user_id FROM auth_identities WHERE email=?")
          .bind(body.data.email)
          .first<string>("user_id");
        if (id) await createAuthSecurityHistory(env.DB).record(id, "signin-failed", now);
        return response(401);
      }
      const binding = createOpaqueAuthToken();
      const challenge = await challenges.begin(proof, binding, now);
      if (!challenge) {
        const player = await createAuthWebSessionStore(env.DB).createVerifiedPlayerPasswordSession(
          proof,
          now,
        );
        return player ? signedIn(player, secure) : response(401);
      }
      return Response.json(
        { challenge: challenge.token },
        {
          status: 202,
          headers: { ...headers, "Set-Cookie": mfaBrowserCookie(binding, 300, secure) },
        },
      );
    }

    const browser = readBinding(request);
    const body = factorForm.safeParse(raw);
    if (!body.success || !authTokenPattern.test(browser)) return response(401);
    const { challenge, method, code } = body.data;
    const account = await challenges.admissionSubject(challenge, browser, now);
    if (!account) return response(401);
    if (!(await limiter.consume(method, account, now))) {
      await createAuthSecurityHistory(env.DB).record(account, "locked-out", now);
      return response(401);
    }
    const next =
      method === "authenticator"
        ? await challenges.complete(challenge, browser, code, now)
        : await challenges.completeWithRecovery(challenge, browser, code, now);
    if (!next) await createAuthSecurityHistory(env.DB).record(account, "signin-failed", now);
    return next ? signedIn(next, secure) : response(401);
  } catch {
    return response(503);
  }
}
