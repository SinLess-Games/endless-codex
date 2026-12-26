import { z } from "zod";
import type { AppEnvironment } from "@/worker/config/environment";
import { createAuthAdmissionStore } from "@/worker/database/auth-admission";
import { createAuthEmailCodeStore } from "@/worker/database/auth-email-codes";
import { createAuthEmailCodeDelivery } from "@/worker/lib/auth/action-email";
import { emailCodeLifetimeMs, emailCodePattern } from "@/worker/lib/auth/email-code";
import { normalizedAuthEmail } from "@/worker/lib/auth/email-identity";
import { authTokenPattern, createOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";

const base = "/api/v1/auth/email-code";
export const AUTH_EMAIL_CODE_START_PATH = base + "/request";
export const AUTH_EMAIL_CODE_VERIFY_PATH = base + "/verify";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const beginShape = z.strictObject({ email: normalizedAuthEmail });
const verifyShape = z.strictObject({ code: z.string().regex(emailCodePattern) });
const keyPattern = /^[a-zA-Z0-9_-]{43}$/;
const cookieName = "ec-email-code";
const cookie = (token: string, ttl: number, secure: boolean) =>
  cookieName +
  "=" +
  token +
  "; HttpOnly; SameSite=Strict; Path=" +
  base +
  "; Max-Age=" +
  ttl +
  (secure ? "; Secure" : "");

function browserChallenge(request: Request) {
  const cookies = (request.headers.get("Cookie") ?? "").split(";").map((part) => part.trim());
  const found = cookies.filter((part) => part.startsWith(cookieName + "="));
  return found.length === 1 ? found[0].slice(cookieName.length + 1) : "";
}

function readKey(encoded: string) {
  const raw = Uint8Array.from(atob(encoded.replace(/-/g, "+").replace(/_/g, "/") + "="), (c) =>
    c.charCodeAt(0),
  );
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

export async function handleEmailCodePreview(
  action: "request" | "verify",
  request: Request,
  env: Env,
  environment: AppEnvironment,
  execution: Pick<ExecutionContext, "waitUntil"> | undefined,
) {
  const vars = env as unknown as Record<string, unknown> | undefined;
  if (
    (environment !== "test" && environment !== "development") ||
    vars?.AUTH_EMAIL_CODE_PREVIEW_ENABLED !== "true"
  )
    return new Response(null, { status: 404, headers });
  const origin = await readAuthPreviewOrigin(
    request,
    vars.AUTH_OAUTH_PREVIEW_ORIGIN,
    environment,
    vars.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  const target = new URL(request.url);
  if (!origin || target.origin !== origin || !env.DB)
    return new Response(null, { status: 404, headers });
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  if (request.headers.get("Origin") !== origin) return new Response(null, { status: 403, headers });
  if (
    target.search ||
    request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase() !== "application/json"
  )
    return new Response(null, { status: 400, headers });

  const active = await env.DB.withSession("first-primary")
    .prepare(
      "SELECT enabled FROM feature_flag_changes WHERE key = 'authEmailCode' ORDER BY revision DESC LIMIT 1",
    )
    .first<number>("enabled");
  if (active !== 1) return new Response(null, { status: 404, headers });
  const secret = vars.AUTH_EMAIL_CODE_KEY;
  const admissionSecret = vars.AUTH_ADMISSION_KEY;
  if (
    typeof secret !== "string" ||
    !keyPattern.test(secret) ||
    typeof admissionSecret !== "string" ||
    !keyPattern.test(admissionSecret) ||
    secret === admissionSecret
  )
    return new Response(null, { status: 503, headers });

  const body: unknown = await request.json().catch(() => null);
  const secure = target.protocol === "https:";
  const now = new Date();
  if (action === "verify") {
    const token = browserChallenge(request);
    const parsed = verifyShape.safeParse(body);
    if (!authTokenPattern.test(token) || !parsed.success)
      return new Response(null, { status: 400, headers });
    const store = createAuthEmailCodeStore(env.DB, await readKey(secret));
    const verified = await store.verify(token, parsed.data.code, now);
    if (!verified) return new Response(null, { status: 400, headers });
    // This preview demonstrates proof of email possession only. It deliberately
    // does not pass an account ID, mint a session, or satisfy privileged MFA.
    return new Response(null, {
      status: 204,
      headers: { ...headers, "Set-Cookie": cookie("", 0, secure) },
    });
  }

  const apiKey = vars.AUTH_RESEND_API_KEY;
  const senderAddress = vars.AUTH_EMAIL_SENDER;
  const appOrigin = vars.AUTH_EMAIL_PUBLIC_ORIGIN;
  if (
    !execution ||
    typeof apiKey !== "string" ||
    typeof senderAddress !== "string" ||
    typeof appOrigin !== "string"
  )
    return new Response(null, { status: 503, headers });
  const token = createOpaqueAuthToken();
  execution.waitUntil(
    Promise.resolve()
      .then(async () => {
        const parsed = beginShape.safeParse(body);
        if (!parsed.success) return;
        const { email } = parsed.data;
        const limiter = createAuthAdmissionStore(env.DB, await readKey(admissionSecret));
        if (!(await limiter.consume("emailSignIn", email, now))) return;
        const deliver = createAuthEmailCodeDelivery({
          apiKey,
          senderAddress,
          appOrigin,
          localPreviewOrigin: origin,
        });
        const store = createAuthEmailCodeStore(env.DB, await readKey(secret));
        const issued = await store.issue(email, token, now);
        if (issued) await deliver(issued.address, issued.code, issued.challengeHash);
      })
      .catch(() => undefined),
  );
  return Response.json(
    { status: "accepted" },
    {
      status: 202,
      headers: { ...headers, "Set-Cookie": cookie(token, emailCodeLifetimeMs / 1000, secure) },
    },
  );
}
