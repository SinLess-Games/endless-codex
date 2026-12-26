import { isStripeSandboxSecretKey } from "@/worker/lib/billing/stripe-sandbox-key";
import { z } from "zod";
import { recordSandboxSubscriptionOwnership } from "@/worker/database/stripe-subscription-ownership";

const accountSchema = z.object({ id: z.string().regex(/^acct_[A-Za-z0-9]+$/) });
const sessionSchema = z.object({
  id: z.string().regex(/^cs_test_[A-Za-z0-9_]+$/),
  object: z.literal("checkout.session"),
  livemode: z.literal(false),
  mode: z.literal("subscription"),
  status: z.literal("complete"),
  payment_status: z.literal("paid"),
  currency: z.literal("usd"),
  amount_total: z.number().int().positive(),
  subscription: z.string().regex(/^sub_[A-Za-z0-9_]+$/),
  customer: z.string().regex(/^cus_[A-Za-z0-9_]+$/),
  client_reference_id: z.string().min(1),
});

/** Provider evidence is retrieved under the sandbox key. The D1 checkout
 * intent is the authoritative owner and price, never webhook metadata.
 * This only binds identity; it does not activate premium entitlements.
 */
export async function bindVerifiedSandboxSubscriptionCheckout(input: {
  db: D1Database;
  apiKey: string;
  expectedAccountId: string;
  sessionId: string;
  createdAt: number;
  fetcher?: typeof fetch;
}) {
  const { db, apiKey, expectedAccountId, sessionId, createdAt, fetcher = fetch } = input;
  if (
    !isStripeSandboxSecretKey(apiKey) ||
    !/^acct_[A-Za-z0-9]+$/.test(expectedAccountId) ||
    !/^cs_test_[A-Za-z0-9_]+$/.test(sessionId)
  )
    throw new Error("Invalid sandbox subscription verification configuration");
  const get = async (path: string) => {
    const response = await fetcher(`https://api.stripe.com/v1/${path}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) throw new Error("Stripe sandbox verification unavailable");
    return response.json() as Promise<unknown>;
  };
  const account = accountSchema.parse(await get("account"));
  if (account.id !== expectedAccountId) throw new Error("Stripe account mismatch");
  const session = sessionSchema.parse(await get(`checkout/sessions/${sessionId}`));
  if (session.id !== sessionId) throw new Error("Stripe session mismatch");
  const intent = await db
    .prepare(
      `SELECT user_id AS userId,kind,usd_cents AS usdCents FROM stripe_sandbox_checkout_intents WHERE session_id=?`,
    )
    .bind(sessionId)
    .first<{ userId: string; kind: string; usdCents: number }>();
  if (
    !intent ||
    (intent.kind !== "monthly" && intent.kind !== "annual") ||
    intent.userId !== session.client_reference_id ||
    intent.usdCents !== session.amount_total
  )
    throw new Error("Subscription Checkout ownership or price mismatch");
  return recordSandboxSubscriptionOwnership(db, {
    subscriptionId: session.subscription,
    customerId: session.customer,
    checkoutSessionId: session.id,
    userId: intent.userId,
    plan: intent.kind,
    usdCents: intent.usdCents,
    createdAt,
  });
}
