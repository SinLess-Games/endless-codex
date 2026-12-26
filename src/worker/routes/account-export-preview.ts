import { z } from "zod";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAccountExportStore } from "@/worker/database/account-export";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";

export const accountExportPreviewBase = "/api/v1/account/data-export";
export const accountExportActions = ["csrf", "status", "request", "download"] as const;
const purpose = "account-data-export";
const freshSessionMs = 300_000;
const headers = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const empty = (status: number) => new Response(null, { status, headers });
const proofRequest = z.strictObject({ password: z.string().min(1).max(1024).optional() });

export async function handleAccountExportPreview(
  action: (typeof accountExportActions)[number],
  request: Request,
  env: Env,
  environment: AppEnvironment,
  background?: (task: () => Promise<unknown>) => void,
) {
  const vars = env as unknown as Record<string, unknown>;
  const origin = await readAuthPreviewOrigin(
    request,
    vars.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  const url = new URL(request.url);
  if (
    (environment !== "development" && environment !== "test") ||
    vars.AUTH_ACCOUNT_EXPORT_PREVIEW_ENABLED !== "true" ||
    !origin ||
    url.origin !== origin ||
    !env.DB ||
    !env.PROFILE_MEDIA
  )
    return empty(404);
  if (request.method !== "POST") return empty(405);
  if (request.headers.get("Origin") !== origin) return empty(403);
  if (url.search || request.headers.get("Content-Type")?.split(";")[0] !== "application/json")
    return empty(400);
  const token = readWebAuthCookie(request);
  if (!token) return empty(401);

  try {
    const db = env.DB.withSession("first-primary");
    const enabled = await db
      .prepare(
        "SELECT enabled FROM feature_flag_changes WHERE key='authEmailPassword' ORDER BY revision DESC LIMIT 1",
      )
      .first<number>("enabled");
    if (enabled !== 1) return empty(404);
    const now = new Date();
    const sessions = createAuthWebSessionStore(env.DB);
    const session = await sessions.findActive(token, now);
    if (!session) return empty(401);
    const identity = () =>
      db
        .prepare(
          `SELECT i.email,p.revision FROM auth_identities i
      LEFT JOIN auth_password_credentials p ON p.user_id=i.user_id
      WHERE i.user_id=? AND i.email_verified_at IS NOT NULL`,
        )
        .bind(session.userId)
        .first<{ email: string; revision: number | null }>();
    const account = await identity();
    if (!account) return empty(401);
    const needsPassword = account.revision !== null;
    const recent = now.getTime() - session.createdAt.getTime() < freshSessionMs;
    if (action === "csrf")
      return Response.json(
        {
          csrfToken: await browserSessionCsrf(token, purpose),
          confirmation: needsPassword ? "password" : recent ? "recent-sign-in" : "sign-in-again",
        },
        { headers },
      );
    if (!(await verifyBrowserSessionCsrf(token, request.headers.get("X-CSRF-Token"), purpose)))
      return empty(403);
    const store = createAccountExportStore(env.DB, env.PROFILE_MEDIA);
    const start = () => background?.(() => store.process(session.userId));
    if (action === "status") {
      const current = await store.status(session.userId, now.getTime());
      if (current.state === "pending") {
        if (current.startable) start();
        return Response.json({ state: "pending" }, { headers });
      }
      return Response.json(current, { headers });
    }
    const parsed = proofRequest.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return empty(400);
    const admissionKey = vars.AUTH_ADMISSION_KEY;
    if (typeof admissionKey !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(admissionKey))
      return empty(503);
    const bytes = Uint8Array.from(
      atob(admissionKey.replace(/-/g, "+").replace(/_/g, "/") + "="),
      (c) => c.charCodeAt(0),
    );
    const mac = await crypto.subtle.importKey(
      "raw",
      bytes,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    const admission = createAuthAdmissionStore(env.DB, mac);
    if (!(await admission.consume("accountExport", session.userId, now))) return empty(429);
    const userId = session.userId;
    if (needsPassword) {
      if (!parsed.data.password || !(await admission.consume("password", account.email, now)))
        return empty(401);
      const proof = await createAuthCredentialStore(env.DB).verifyFirstFactor(
        account.email,
        parsed.data.password,
      );
      if (proof?.userId !== userId || proof.credentialRevision !== account.revision)
        return empty(401);
    } else if (!recent || parsed.data.password !== undefined) return empty(401);
    async function stillVerified() {
      const checkedAt = new Date();
      const [active, current] = await Promise.all([
        sessions.findActive(token ?? "", checkedAt),
        identity(),
      ]);
      return (
        !!active &&
        active.id === session?.id &&
        !!current &&
        current.revision === account?.revision &&
        (needsPassword || checkedAt.getTime() - active.createdAt.getTime() < freshSessionMs)
      );
    }

    if (action === "request") {
      if (!(await stillVerified())) return empty(401);
      await store.enqueue(userId, Date.now());
      const current = await store.status(userId, Date.now());
      if (current.state === "idle") return empty(401);
      if (current.state === "ready") return Response.json(current, { headers });
      start();
      return Response.json({ state: "pending" }, { status: 202, headers });
    }
    const object = await store.download(userId, new Date());
    if (!object) return empty(404);
    if (!(await stillVerified())) {
      await object.body.cancel();
      return empty(401);
    }
    return new Response(object.body, {
      headers: {
        ...headers,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": 'attachment; filename="endless-codex-data.json"',
      },
    });
  } catch {
    return empty(503);
  }
}
