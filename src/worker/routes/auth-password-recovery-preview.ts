import { verifyTurnstile, hostedAuthAdmission } from "@/worker/lib/auth/turnstile";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { createAuthEmailDelivery } from "@/worker/lib/auth/action-email";
import { createPasswordRecoveryProcessor } from "@/worker/lib/auth/password-recovery";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";

export const AUTH_PASSWORD_RECOVERY_PREVIEW_PATH = "/api/v1/auth/request-password-reset";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

export async function requestPasswordRecoveryPreview(
  request: Request,
  env: Env,
  environment: AppEnvironment,
  execution: Pick<ExecutionContext, "waitUntil"> | undefined,
): Promise<Response> {
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (
    (environment !== "test" && environment !== "development") ||
    vars?.AUTH_RECOVERY_PREVIEW_ENABLED !== "true"
  )
    return new Response(null, { status: 404, headers });

  const origin = await readAuthPreviewOrigin(
    request,
    vars.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  const url = new URL(request.url);
  if (!origin || url.origin !== origin || !env.DB)
    return new Response(null, { status: 404, headers });
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  if (request.headers.get("Origin") !== origin) return new Response(null, { status: 403, headers });
  if (
    url.search ||
    request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    return new Response(null, { status: 400, headers });

  const allowed = await env.DB.withSession("first-primary")
    .prepare(
      "SELECT enabled FROM feature_flag_changes WHERE key = 'authEmailPassword' ORDER BY revision DESC LIMIT 1",
    )
    .first<number>("enabled");
  if (allowed !== 1) return new Response(null, { status: 404, headers });

  const secret = vars.AUTH_ADMISSION_KEY;
  const apiKey = vars.AUTH_RESEND_API_KEY;
  const senderAddress = vars.AUTH_EMAIL_SENDER;
  const appOrigin = vars.AUTH_EMAIL_PUBLIC_ORIGIN;
  if (
    !execution ||
    typeof secret !== "string" ||
    !/^[a-zA-Z0-9_-]{43}$/.test(secret) ||
    typeof apiKey !== "string" ||
    typeof senderAddress !== "string" ||
    typeof appOrigin !== "string"
  )
    return new Response(null, { status: 503, headers });

  const rawBody: unknown = await request.json().catch(() => null);
  const verified = await verifyTurnstile(vars, origin, "password-recovery", rawBody);
  if (!verified.ok) return new Response(null, { status: 403, headers });
  if (!(await hostedAuthAdmission(vars, origin, request, env.DB)))
    return Response.json({ status: "accepted" }, { status: 202, headers });
  const body = verified.body;
  const started = new Date();
  // Defer all per-contact work, including admission and D1 lookup, so browser
  // timing/status does not reveal whether there is an eligible account.
  execution.waitUntil(
    Promise.resolve()
      .then(async () => {
        const raw = Uint8Array.from(atob(secret.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) =>
          c.charCodeAt(0),
        );
        const key = await crypto.subtle.importKey(
          "raw",
          raw,
          { name: "HMAC", hash: "SHA-256" },
          false,
          ["sign"],
        );
        const deliver = createAuthEmailDelivery({
          apiKey,
          senderAddress,
          appOrigin,
          localPreviewOrigin: origin,
        });
        const process = createPasswordRecoveryProcessor(
          env.DB,
          createAuthAdmissionStore(env.DB, key),
          deliver,
        );
        await process(body, started);
      })
      .catch(() => undefined),
  );
  return Response.json({ status: "accepted" }, { status: 202, headers });
}
