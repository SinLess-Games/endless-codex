import { z } from "zod";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { createAuthSessionManagementStore } from "@/worker/database/auth-session-management";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";

export const AUTH_SESSION_MANAGEMENT_PREVIEW_BASE = "/api/v1/auth/sessions";
export const sessionManagementPreviewActions = ["csrf", "list", "revoke", "revoke-all"] as const;
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const empty = (status: number) => new Response(null, { status, headers });
const password = z.string().min(1).max(1024);
const one = z
  .strictObject({ kind: z.enum(["web", "native"]), id: z.uuid(), password })
  .transform(({ kind, id, password }) => ({ scope: { kind, id }, password }));
const all = z
  .strictObject({ password })
  .transform(({ password }) => ({ scope: "all" as const, password }));
const purpose = "session-management";

export async function handleSessionManagementPreview(
  action: (typeof sessionManagementPreviewActions)[number],
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  if (environment !== "development" && environment !== "test") return empty(404);
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (vars?.AUTH_SESSION_MANAGEMENT_PREVIEW_ENABLED !== "true") return empty(404);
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

  try {
    const db = env.DB.withSession("first-primary");
    const enabled = await db
      .prepare(
        "SELECT enabled FROM feature_flag_changes WHERE key='authEmailPassword' ORDER BY revision DESC LIMIT 1",
      )
      .first<number>("enabled");
    if (enabled !== 1) return empty(404);
    const token = readWebAuthCookie(request);
    const now = new Date();
    if (!token) return empty(401);
    const session = await createAuthWebSessionStore(env.DB).findActive(token, now);
    if (!session) return empty(401);
    const email = await db
      .prepare(
        "SELECT email FROM auth_identities WHERE user_id = ? AND email_verified_at IS NOT NULL",
      )
      .bind(session.userId)
      .first<string>("email");
    if (!email) return empty(401);
    if (action === "csrf") {
      return Response.json({ csrfToken: await browserSessionCsrf(token, purpose) }, { headers });
    }
    if (!(await verifyBrowserSessionCsrf(token, request.headers.get("X-CSRF-Token"), purpose)))
      return empty(403);

    const store = createAuthSessionManagementStore(env.DB);
    if (action === "list") {
      const result = await store.list(token, now);
      return result ? Response.json(result, { headers }) : empty(401);
    }
    const body: unknown = await request.json().catch(() => null);
    const parsed = (action === "revoke" ? one : all).safeParse(body);
    if (!parsed.success) return empty(400);
    const admissionKey = vars.AUTH_ADMISSION_KEY;
    if (typeof admissionKey !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(admissionKey))
      return empty(503);
    const keyBytes = Uint8Array.from(
      atob(admissionKey.replace(/-/g, "+").replace(/_/g, "/") + "="),
      (char) => char.charCodeAt(0),
    );
    const mac = await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
    if (!(await createAuthAdmissionStore(env.DB, mac).consume("password", email, now)))
      return empty(401);
    const proof = await createAuthCredentialStore(env.DB).verifyFirstFactor(
      email,
      parsed.data.password,
    );
    if (proof?.userId !== session.userId) return empty(401);

    const { scope } = parsed.data;
    if (!(await store.revoke(token, proof.credentialRevision, new Date(), scope)))
      return empty(404);
    if (scope !== "all" && (scope.kind !== "web" || scope.id !== session.id)) return empty(204);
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
  } catch {
    return empty(503);
  }
}
