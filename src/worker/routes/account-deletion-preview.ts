import { z } from "zod";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAccountDeletionStore } from "@/worker/database/account-deletion";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { normalizedAuthEmail } from "@/worker/lib/auth/email-identity";
import { readLoopbackAuthOrigin } from "@/worker/lib/auth/preview-origin";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";

export const deletionBase = "/api/v1/account/deletion-preview";
export const deletionActions = ["status", "schedule", "cancel"] as const;
const purpose = "account-deletion";
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const empty = (status: number) => new Response(null, { headers, status });
const schedule = z.strictObject({
  confirmation: z.literal("DELETE MY ACCOUNT"),
  password: z.string().min(1).max(1024).optional(),
});
const recovery = z.strictObject({
  email: normalizedAuthEmail,
  code: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[0-9a-f]{64}$/),
});

async function admission(env: Env, raw: unknown) {
  if (typeof raw !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(raw)) return null;
  const bytes = Uint8Array.from(atob(raw.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) =>
    c.charCodeAt(0),
  );
  const key = await crypto.subtle.importKey(
    "raw",
    bytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return createAuthAdmissionStore(env.DB, key);
}

export async function handleAccountDeletionPreview(
  action: (typeof deletionActions)[number],
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  const vars = env as unknown as Record<string, unknown>;
  const origin = readLoopbackAuthOrigin(vars.AUTH_OAUTH_PREVIEW_ORIGIN);
  const url = new URL(request.url);
  if (
    (environment !== "development" && environment !== "test") ||
    vars.AUTH_ACCOUNT_DELETION_PREVIEW_ENABLED !== "true" ||
    !origin ||
    url.origin !== origin ||
    !env.DB
  )
    return empty(404);
  if (request.method !== "POST") return empty(405);
  if (request.headers.get("Origin") !== origin) return empty(403);
  if (url.search || request.headers.get("Content-Type")?.split(";")[0] !== "application/json")
    return empty(400);

  try {
    const now = new Date();
    const store = createAccountDeletionStore(env.DB);
    if (action === "cancel") {
      const input = recovery.safeParse(await request.json().catch(() => null));
      if (!input.success) return empty(400);
      const rate = await admission(env, vars.AUTH_ADMISSION_KEY);
      if (!rate) return empty(503);
      if (!(await rate.consume("accountDeletionRecovery", input.data.email, now)))
        return empty(429);
      return empty((await store.cancel(input.data.email, input.data.code, now)) ? 204 : 404);
    }

    const db = env.DB.withSession("first-primary");
    if (
      (await db
        .prepare(
          "SELECT enabled FROM feature_flag_changes WHERE key='authEmailPassword' ORDER BY revision DESC LIMIT 1",
        )
        .first<number>("enabled")) !== 1
    )
      return empty(404);
    const token = readWebAuthCookie(request);
    if (!token) return empty(401);
    const session = await createAuthWebSessionStore(env.DB).findActive(token, now);
    if (!session) return empty(401);
    const identity = await db
      .prepare(
        `SELECT i.email,p.revision FROM auth_identities i
      LEFT JOIN auth_password_credentials p ON p.user_id=i.user_id
      WHERE i.user_id=? AND i.email_verified_at IS NOT NULL`,
      )
      .bind(session.userId)
      .first<{ email: string; revision: number | null }>();
    if (!identity) return empty(401);
    const blockers = await store.blockers(session.userId);
    const fresh = now.getTime() - session.createdAt.getTime() < 300_000;
    if (action === "status")
      return Response.json(
        {
          ...blockers,
          confirmation:
            identity.revision !== null ? "password" : fresh ? "recent-sign-in" : "sign-in-again",
          csrfToken: await browserSessionCsrf(token, purpose),
        },
        { headers },
      );
    if (!(await verifyBrowserSessionCsrf(token, request.headers.get("X-CSRF-Token"), purpose)))
      return empty(403);
    const input = schedule.safeParse(await request.json().catch(() => null));
    if (!input.success) return empty(400);
    if (blockers.staff || blockers.sharedCampaigns > 0) return empty(409);
    const rate = await admission(env, vars.AUTH_ADMISSION_KEY);
    if (!rate) return empty(503);
    if (!(await rate.consume("accountDeletion", session.userId, now))) return empty(429);
    if (identity.revision !== null) {
      if (!input.data.password || !(await rate.consume("password", identity.email, now)))
        return empty(401);
      const verified = await createAuthCredentialStore(env.DB).verifyFirstFactor(
        identity.email,
        input.data.password,
      );
      if (verified?.userId !== session.userId || verified.credentialRevision !== identity.revision)
        return empty(401);
    } else if (!fresh || input.data.password !== undefined) return empty(401);
    const scheduled = await store.schedule({
      sessionToken: token,
      userId: session.userId,
      revision: identity.revision,
      now: new Date(),
    });
    if (!scheduled) return empty(409);
    const secure = url.protocol === "https:";
    const cookie =
      (secure ? "__Secure-" : "") +
      "authjs.session-token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" +
      (secure ? "; Secure" : "");
    return Response.json(
      { recoveryCode: scheduled.recoveryCode, recoverUntil: scheduled.recoverUntil.toISOString() },
      { status: 202, headers: { ...headers, "Set-Cookie": cookie } },
    );
  } catch {
    return empty(503);
  }
}
