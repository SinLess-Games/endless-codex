import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { authenticated, eligible, sessionArgs } from "@/worker/database/authorization";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import {
  browserSessionCsrf,
  verifyBrowserSessionCsrf,
  readWebAuthCookie,
} from "@/worker/lib/auth/session-csrf";

const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

/** Navigation uses the same primary-written, revocation-aware session lookup
 * as protected account routes, independently of configured OAuth providers.
 */
export async function accountNavigationStatus(
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (
    request.method !== "GET" ||
    !env?.DB ||
    !(await readAuthPreviewOrigin(
      request,
      vars?.AUTH_OAUTH_PREVIEW_ORIGIN,
      environment,
      vars?.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
    ))
  )
    return new Response(null, { status: 404, headers });

  const token = readWebAuthCookie(request);
  const args = token ? await sessionArgs(token, new Date()) : null;
  const account = args
    ? await env.DB.withSession("first-primary")
        .prepare(
          "SELECT s.expires_at,coalesce(a.role,'player') AS role" +
            authenticated +
            " LEFT JOIN staff_role_assignments a ON a.user_id=s.user_id AND a.revoked_at IS NULL AND a.granted_at<s.created_at" +
            eligible,
        )
        .bind(...args)
        .first<{ expires_at: number; role: string }>()
    : null;
  return Response.json(
    {
      signedIn: !!account,
      expiresAt: account?.expires_at ?? null,
      ...(account ? { accountRole: account.role } : {}),
    },
    { headers },
  );
}

/** Current-browser sign-out is independent of provider/registration flags.
 * It never revokes other devices and does not require reentering a password. */
export async function accountSignOut(request: Request, env: Env, environment: AppEnvironment) {
  const vars = env as unknown as Record<string, unknown> | undefined;
  const origin = await readAuthPreviewOrigin(
    request,
    vars?.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars?.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  if (!origin || !env?.DB) return new Response(null, { status: 404, headers });
  const token = readWebAuthCookie(request);
  const purpose = "session-management";
  if (request.method === "GET")
    return Response.json(
      { csrfToken: token ? await browserSessionCsrf(token, purpose) : null },
      { headers },
    );
  if (request.method !== "POST") return new Response(null, { status: 405, headers });
  if (request.headers.get("Origin") !== origin) return new Response(null, { status: 403, headers });
  if (
    token &&
    !(await verifyBrowserSessionCsrf(token, request.headers.get("X-CSRF-Token"), purpose))
  )
    return new Response(null, { status: 403, headers });
  if (token) await createAuthWebSessionStore(env.DB).revoke(token, new Date());
  const secure = new URL(request.url).protocol === "https:";
  return new Response(null, {
    status: 204,
    headers: {
      ...headers,
      "Set-Cookie":
        (secure ? "__Secure-" : "") +
        "authjs.session-token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" +
        (secure ? "; Secure" : ""),
    },
  });
}
