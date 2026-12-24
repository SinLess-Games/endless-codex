import { verifyTurnstile, hostedAuthAdmission } from "@/worker/lib/auth/turnstile";
import { z } from "zod";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { normalizedAuthEmail } from "@/worker/lib/auth/email-identity";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthCredentialStore } from "@/worker/database/auth-credentials";
import { createAccountEmailService } from "@/worker/lib/auth/account-email-service";
import { createAuthEmailDelivery } from "@/worker/lib/auth/action-email";
import { authTokenPattern } from "@/worker/lib/auth/opaque-token";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";

export const AUTH_REGISTRATION_PREVIEW_PATH = "/api/v1/auth/register";
export const AUTH_VERIFICATION_RESEND_PREVIEW_PATH = "/api/v1/auth/resend-verification";
export const AUTH_PASSWORD_RESET_PREVIEW_PATH = "/api/v1/auth/reset-password";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const resetInput = z.strictObject({
  token: z.string().regex(authTokenPattern),
  password: z.string().max(1024),
});
const resendInput = z.strictObject({
  email: normalizedAuthEmail,
  password: z.string().max(1024),
});
const problem = (status: number, text: string) =>
  Response.json({ error: text }, { status, headers });
const accepted = () => Response.json({ status: "accepted" }, { status: 202, headers });

export async function handleCredentialPreview(
  kind: "register" | "reset" | "resend",
  request: Request,
  env: Env,
  environment: AppEnvironment,
  execution?: Pick<ExecutionContext, "waitUntil">,
): Promise<Response> {
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (
    (environment !== "test" && environment !== "development") ||
    vars?.AUTH_CREDENTIALS_PREVIEW_ENABLED !== "true" ||
    (kind === "resend" && vars.AUTH_EMAIL_VERIFICATION_PREVIEW_ENABLED !== "true")
  ) {
    return new Response(null, { status: 404, headers });
  }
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
  ) {
    return problem(400, "Invalid auth request");
  }
  const primary = env.DB.withSession("first-primary");
  const flag = kind === "reset" ? "authEmailPassword" : "registration";
  const enabled = await primary
    .prepare(
      "SELECT enabled FROM feature_flag_changes WHERE key = ? ORDER BY revision DESC LIMIT 1",
    )
    .bind(flag)
    .first<number>("enabled");
  if (enabled !== 1) return new Response(null, { status: 404, headers });

  const store = createAuthCredentialStore(env.DB);
  let data: unknown = await request.json().catch(() => null);
  if (kind === "register") {
    const verified = await verifyTurnstile(vars, origin, "signup", data);
    if (!verified.ok) return problem(403, "Bot verification required. Please try again.");
    data = verified.body;
    const email = normalizedAuthEmail.safeParse((data as Record<string, unknown> | null)?.email);
    if (!email.success) return problem(400, "Invalid registration");
    if (!(await hostedAuthAdmission(vars, origin, request, env.DB, email.data))) return accepted();
  }
  if (kind === "reset") {
    const reset = resetInput.safeParse(data);
    if (!reset.success) return problem(400, "Invalid password reset");
    try {
      const ok = await store.resetPassword(reset.data.token, reset.data.password, new Date());
      return ok
        ? new Response(null, { status: 204, headers })
        : problem(400, "Invalid password reset");
    } catch (error) {
      return error instanceof RangeError
        ? problem(400, "Invalid password reset")
        : problem(503, "Password reset unavailable");
    }
  }

  const termsVersion = vars.AUTH_PREVIEW_TERMS_VERSION;
  const privacyVersion = vars.AUTH_PREVIEW_PRIVACY_VERSION;
  const apiKey = vars.AUTH_RESEND_API_KEY;
  const from = vars.AUTH_EMAIL_SENDER;
  const appOrigin = vars.AUTH_EMAIL_PUBLIC_ORIGIN;
  if (
    typeof termsVersion !== "string" ||
    !termsVersion ||
    typeof privacyVersion !== "string" ||
    !privacyVersion ||
    typeof apiKey !== "string" ||
    typeof from !== "string" ||
    typeof appOrigin !== "string"
  ) {
    return problem(503, "Registration unavailable");
  }
  let send: ReturnType<typeof createAuthEmailDelivery>;
  try {
    send = createAuthEmailDelivery({
      apiKey,
      senderAddress: from,
      appOrigin,
      localPreviewOrigin: origin,
    });
  } catch {
    return problem(503, "Registration unavailable");
  }
  if (kind === "resend") {
    const secret = vars.AUTH_ADMISSION_KEY;
    if (!execution || typeof secret !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(secret)) {
      return problem(503, "Verification resend unavailable");
    }
    const started = new Date();
    // Keep account existence and password validity out of the HTTP response.
    execution.waitUntil(
      Promise.resolve()
        .then(async () => {
          const values = resendInput.safeParse(data);
          if (!values.success) return;
          const bytes = Uint8Array.from(
            atob(secret.replace(/-/g, "+").replace(/_/g, "/") + "="),
            (c) => c.charCodeAt(0),
          );
          const mac = await crypto.subtle.importKey(
            "raw",
            bytes,
            { name: "HMAC", hash: "SHA-256" },
            false,
            ["sign"],
          );
          if (
            !(await createAuthAdmissionStore(env.DB, mac).consume(
              "verificationEmail",
              values.data.email,
              started,
            ))
          )
            return;
          const proof = await store.authorizeVerificationResend(
            values.data.email,
            values.data.password,
          );
          if (proof)
            await createAccountEmailService(env.DB, send).issueForAuthorizedAccount(
              proof.userId,
              "verify_email",
              started,
            );
        })
        .catch(() => undefined),
    );
    return accepted();
  }

  try {
    const now = new Date();
    const registered = await store.register(data, { termsVersion, privacyVersion }, now);
    await createAccountEmailService(env.DB, send).issueForAuthorizedAccount(
      registered.userId,
      "verify_email",
      now,
    );
    return accepted();
  } catch (error) {
    if (
      error instanceof z.ZodError ||
      error instanceof RangeError ||
      (error instanceof Error && error.message === "Registration policy acceptance is not current")
    ) {
      return problem(400, "Invalid registration");
    }
    if (
      error instanceof Error &&
      error.message.includes("UNIQUE constraint failed: auth_identities.email")
    ) {
      return accepted();
    }
    return problem(503, "Registration unavailable");
  }
}
