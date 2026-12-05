import { isStripeSandboxSecretKey } from "@/worker/lib/billing/stripe-sandbox-key";
import {
  approvedCheckoutPrice,
  checkoutRequestSchema,
  createSandboxCheckoutSession,
} from "@/worker/lib/billing/stripe-checkout";
import { recordSignedInStripeCheckoutIntent } from "@/worker/database/stripe-checkout-intents";
import { authenticated, eligible, sessionArgs } from "@/worker/database/authorization";
import { readLoopbackAuthOrigin } from "@/worker/lib/auth/preview-origin";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";

export const STRIPE_CHECKOUT_PREVIEW_PATH = "/api/v1/billing/stripe/checkout-preview";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const empty = (status: number) => new Response(null, { status, headers });

/** Development-only checkout. The signed-in account, not request metadata,
 * owns the Checkout session. Fail closed on missing migrations or secrets.
 */
export async function handleStripeCheckoutPreview(request: Request, env: Env, environment: string) {
  if (environment !== "development" && environment !== "test") return empty(404);
  const vars = env as unknown as Record<string, unknown>;
  const origin = readLoopbackAuthOrigin(vars.AUTH_OAUTH_PREVIEW_ORIGIN);
  if (
    vars.STRIPE_SANDBOX_CHECKOUT_PREVIEW_ENABLED !== "true" ||
    !origin ||
    !env.DB ||
    new URL(request.url).origin !== origin
  )
    return empty(404);
  if (request.method !== "POST") return empty(405);
  if (request.headers.get("Origin") !== origin) return empty(403);
  if (
    new URL(request.url).search ||
    request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json"
  )
    return empty(400);
  const token = readWebAuthCookie(request);
  if (!token) return empty(401);
  // Authenticated clients obtain a purpose-bound CSRF proof without starting
  // a payment. Both actions require an active verified, MFA-compliant session.
  const csrfRequest = request.headers.get("X-Checkout-Action") === "csrf";
  if (
    !csrfRequest &&
    !(await verifyBrowserSessionCsrf(token, request.headers.get("X-CSRF-Token"), "stripe-checkout"))
  )
    return empty(403);
  const parsed = csrfRequest
    ? null
    : checkoutRequestSchema.safeParse(await request.json().catch(() => null));
  if (
    !csrfRequest &&
    (!parsed?.success || !approvedCheckoutPrice(parsed.data.kind, parsed.data.usdCents))
  )
    return empty(400);
  const apiKey = vars.STRIPE_SANDBOX_SECRET_KEY;
  if (!csrfRequest && !isStripeSandboxSecretKey(apiKey)) return empty(503);
  try {
    const db = env.DB.withSession("first-primary");
    const sessionInput = await sessionArgs(token, new Date());
    if (!sessionInput) return empty(401);
    const session = await db
      .prepare("SELECT s.user_id AS userId" + authenticated + eligible)
      .bind(...sessionInput)
      .first<{ userId: string }>();
    if (!session) return empty(401);
    if (csrfRequest)
      return Response.json(
        { csrfToken: await browserSessionCsrf(token, "stripe-checkout") },
        { headers },
      );
    if (!parsed?.success || !isStripeSandboxSecretKey(apiKey)) return empty(503);
    const { kind, usdCents } = parsed.data;
    // Confirm the required D1 migration exists *before* contacting Stripe.
    const table = await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='stripe_sandbox_checkout_intents'",
      )
      .first();
    if (!table) return empty(503);
    const idempotencyKey = `checkout_${crypto.randomUUID().replace(/-/g, "")}`;
    const checkout = await createSandboxCheckoutSession({
      apiKey,
      kind,
      usdCents,
      userId: session.userId,
      origin,
      idempotencyKey,
    });
    const owned = await recordSignedInStripeCheckoutIntent(env.DB, {
      checkoutSessionId: checkout.id,
      userId: session.userId,
      kind,
      usdCents,
      sessionToken: token,
      now: new Date(),
    });
    if (!owned) return empty(503);
    return Response.json({ url: checkout.url }, { headers });
  } catch {
    // Never return an unrecorded checkout URL; any orphan requires reconciliation.
    return empty(503);
  }
}
