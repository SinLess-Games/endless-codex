import { DEVELOPMENT_ORIGIN } from "@/shared/constants/application";
import type { AppEnvironment } from "@/worker/config/environment";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";

const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

/** Advertise the hosted developer-only account UI after the same verified
 * Access and explicit origin gate used by its backend. No identity or
 * secret is returned, and every individual route still checks its flags.
 */
export async function hostedAuthPreviewStatus(
  request: Request,
  env: Env,
  environment: AppEnvironment,
) {
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (
    request.method !== "GET" ||
    environment !== "development" ||
    new URL(request.url).origin !== DEVELOPMENT_ORIGIN ||
    !env?.DB ||
    !(await readAuthPreviewOrigin(
      request,
      vars?.AUTH_OAUTH_PREVIEW_ORIGIN,
      environment,
      vars?.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
    ))
  )
    return new Response(null, { status: 404, headers });
  return Response.json(
    {
      enabled: true,
      ...(vars?.AUTH_PRODUCT_ROUTES_ENABLED === "true" ? { authorization: true } : {}),
      ...(vars?.AUTH_ACCOUNT_PROFILE_PREVIEW_ENABLED === "true" ? { profile: true } : {}),
      ...(vars?.AUTH_ACCOUNT_EXPORT_PREVIEW_ENABLED === "true" && env.PROFILE_MEDIA
        ? { accountExport: true }
        : {}),
    },
    { headers },
  );
}
