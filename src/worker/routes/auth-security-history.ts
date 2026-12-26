import { createAuthSecurityHistory } from "@/worker/database/auth-security-history";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import { readWebAuthCookie } from "@/worker/lib/auth/session-csrf";
import type { AppEnvironment } from "@/worker/config/environment";
export async function securityHistory(request: Request, env: Env, environment: AppEnvironment) {
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  const vars = env as unknown as Record<string, unknown>;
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
  if (!session) return new Response(null, { status: 401, headers });
  return Response.json(
    { events: await createAuthSecurityHistory(env.DB).list(session.userId, new Date()) },
    { headers },
  );
}
