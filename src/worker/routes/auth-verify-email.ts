import { z } from "zod";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthActionTokenStore } from "@/worker/database/auth-action-tokens";
import { authTokenPattern } from "@/worker/lib/auth/opaque-token";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";

export const AUTH_VERIFY_EMAIL_PATH = "/api/v1/auth/verify-email";
const requestSchema = z.strictObject({ token: z.string().regex(authTokenPattern) });
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

function invalidToken() {
  // Do not distinguish expired, spent, address-changed, or unknown tokens.
  return Response.json({ error: "Invalid or expired verification link" }, { status: 400, headers });
}

export async function verifyEmailPreview(
  request: Request,
  bindings: Env,
  environment: AppEnvironment,
): Promise<Response> {
  const bindingsRecord = bindings as unknown as Record<string, unknown> | undefined;
  if (
    (environment !== "development" && environment !== "test") ||
    bindingsRecord?.AUTH_EMAIL_VERIFICATION_PREVIEW_ENABLED !== "true"
  ) {
    return new Response(null, { status: 404, headers });
  }

  const origin = await readAuthPreviewOrigin(
    request,
    bindingsRecord.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    bindingsRecord.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  const url = new URL(request.url);
  if (!origin || url.origin !== origin || !bindings.DB) {
    return new Response(null, { status: 404, headers });
  }
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  }
  // Redemption is explicit. Never let a crawler consume a token with a GET.
  // The ordinary app origin guard also runs, but this browser-only route
  // requires the exact origin rather than allowing native shell origins.
  if (request.headers.get("Origin") !== origin) {
    return new Response(null, { status: 403, headers });
  }
  if (
    url.search ||
    request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  ) {
    return invalidToken();
  }

  const result = requestSchema.safeParse(await request.json().catch(() => null));
  if (!result.success) return invalidToken();
  const verified = await createAuthActionTokenStore(bindings.DB).verifyEmail(
    result.data.token,
    new Date(),
  );
  return verified ? new Response(null, { status: 204, headers }) : invalidToken();
}
