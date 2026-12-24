import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthWebSessionStore } from "@/worker/database/auth-web-sessions";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import { readWebAuthCookie } from "@/worker/lib/auth/session-csrf";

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
