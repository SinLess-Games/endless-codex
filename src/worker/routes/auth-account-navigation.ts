import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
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
  const session = token
    ? await createAuthWebSessionStore(env.DB).findActive(token, new Date())
    : null;
  return Response.json(
    { signedIn: !!session, expiresAt: session?.expiresAt.getTime() ?? null },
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
