import qrcode from "qrcode-generator";
import { z } from "zod";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { createAuthTotpFactorStore } from "@/worker/database/auth-totp-factors";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";
import { encodeAuthenticatorSetup } from "@/worker/lib/auth/totp-provisioning";

const base = "/api/v1/auth/mfa/enroll";
export const AUTH_ENROLLMENT_CSRF_PATH = base + "/csrf";
export const AUTH_ENROLLMENT_START_PATH = base + "/start";
export const AUTH_ENROLLMENT_CONFIRM_PATH = base + "/confirm";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const setup = z.strictObject({ password: z.string().max(1024) });
const responses = z.strictObject({ factorId: z.uuid(), code: z.string().regex(/^[0-9]{6}$/) });
const empty = (status: number) => new Response(null, { status, headers });
const decode = (value: string) =>
  Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) => c.charCodeAt(0));

function qrMatrix(uri: string) {
  const qr = qrcode(0, "M");
  qr.addData(uri, "Byte");
  qr.make();
  const width = qr.getModuleCount();
  return Array.from({ length: width }, (_, row) =>
    Array.from({ length: width }, (_, column) => (qr.isDark(row, column) ? "1" : "0")).join(""),
  );
}

export async function handleAuthenticatorEnrollment(
  action: "csrf" | "start" | "confirm",
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  if (environment !== "development" && environment !== "test") return empty(404);
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (
    vars?.AUTH_MFA_ENROLLMENT_PREVIEW_ENABLED !== "true" ||
    vars.AUTH_MFA_PREVIEW_ENABLED !== "true"
  )
    return empty(404);
  const target = new URL(request.url);
  const origin = await readAuthPreviewOrigin(
    request,
    vars.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  if (!origin || target.origin !== origin || !env.DB) return empty(404);
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  if (request.headers.get("Origin") !== origin) return empty(403);
  if (
    target.search ||
    request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    return empty(400);
  const db = env.DB.withSession("first-primary");
  const flag = await db
    .prepare(
      "SELECT enabled FROM feature_flag_changes WHERE key='authEmailPassword' ORDER BY revision DESC LIMIT 1",
    )
    .first<number>("enabled");
  if (flag !== 1) return empty(404);
  const token = readWebAuthCookie(request);
  const now = new Date();
  if (!token) return empty(401);
  const session = await createAuthWebSessionStore(env.DB).findActive(token, now);
  if (!session) return empty(401);
  if (action === "csrf")
    return Response.json(
      { csrfToken: await browserSessionCsrf(token, "authenticator-enrollment") },
      { headers },
    );
  if (
    !(await verifyBrowserSessionCsrf(
      token,
      request.headers.get("X-CSRF-Token"),
      "authenticator-enrollment",
    ))
  )
    return empty(403);
  const admissionKey = vars.AUTH_ADMISSION_KEY;
  const encryptionKey = vars.AUTH_TOTP_PREVIEW_KEY;
  if (
    typeof admissionKey !== "string" ||
    !secretPattern.test(admissionKey) ||
    typeof encryptionKey !== "string" ||
    !secretPattern.test(encryptionKey) ||
    admissionKey === encryptionKey
  )
    return empty(503);

  try {
    const payload: unknown = await request.json().catch(() => null);
    const mac = await crypto.subtle.importKey(
      "raw",
      decode(admissionKey),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const limiter = createAuthAdmissionStore(env.DB, mac);
    const factors = createAuthTotpFactorStore(env.DB, (version) =>
      version === 1
        ? crypto.subtle.importKey("raw", decode(encryptionKey), { name: "AES-GCM" }, false, [
            "encrypt",
            "decrypt",
          ])
        : Promise.resolve(null),
    );
    if (action === "confirm") {
      const form = responses.safeParse(payload);
      if (!form.success) return empty(400);
      if (!(await limiter.consume("authenticator", session.userId, now))) return empty(401);
      const success = await factors.confirmEnrollment(
        session.userId,
        form.data.factorId,
        form.data.code,
        now,
        session.id,
      );
      if (!success) return empty(401);
      const secure = target.protocol === "https:";
      const name = (secure ? "__Secure-" : "") + "authjs.session-token";
      return new Response(null, {
        status: 204,
        headers: {
          ...headers,
          "Set-Cookie":
            name + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + (secure ? "; Secure" : ""),
        },
      });
    }

    const form = setup.safeParse(payload);
    if (!form.success) return empty(400);
    const email = await db
      .prepare(
        "SELECT email FROM auth_identities WHERE user_id=? AND email_verified_at IS NOT NULL",
      )
      .bind(session.userId)
      .first<string>("email");
    if (!email || !(await limiter.consume("password", email, now))) return empty(401);
    const proof = await createAuthCredentialStore(env.DB).verifyFirstFactor(
      email,
      form.data.password,
    );
    if (!proof || proof.userId !== session.userId) return empty(401);
    const pending = await factors.beginEnrollment(session.userId, 1, now, {
      sessionId: session.id,
      passwordRevision: proof.credentialRevision,
    });
    if (!pending) return empty(409);
    const formatted = encodeAuthenticatorSetup(pending.seed, email);
    // All rendering happens locally. Neither the seed nor the QR payload is
    // sent to an image service, logs, a CDN cache, or a URL.
    return Response.json(
      {
        factorId: pending.factorId,
        manualKey: formatted.manualKey,
        matrix: qrMatrix(formatted.uri),
      },
      { status: 201, headers },
    );
  } catch {
    return empty(503);
  }
}
