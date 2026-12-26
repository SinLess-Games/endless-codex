import { fulfillBillingPurchase } from "@/worker/database/billing-purchases";
import { approvedCheckoutPrice } from "@/worker/lib/billing/stripe-checkout";

type VerifiedCheckout = {
  sessionId: string;
  paymentIntentId: string;
  accountId: string;
  livemode: boolean;
  paymentStatus: string;
  currency: string;
  amountTotal: number;
};

/** Only call with a Checkout session independently retrieved from Stripe using
 * the expected sandbox account's secret key. Never pass raw webhook/client data.
 * This function does not authenticate Stripe responses itself.
 */
export async function fulfillVerifiedSandboxCheckout(
  db: D1Database,
  checkout: VerifiedCheckout,
  expectedAccountId: string,
  now: Date,
) {
  if (
    !/^acct_[A-Za-z0-9]+$/.test(expectedAccountId) ||
    checkout.accountId !== expectedAccountId ||
    checkout.livemode !== false ||
    checkout.paymentStatus !== "paid" ||
    checkout.currency.toLowerCase() !== "usd" ||
    !/^cs_test_[A-Za-z0-9_]+$/.test(checkout.sessionId) ||
    !/^pi_[A-Za-z0-9_]+$/.test(checkout.paymentIntentId) ||
    !Number.isSafeInteger(checkout.amountTotal)
  )
    throw new Error("Unverified sandbox payment");
  const intent = await db
    .prepare(
      `SELECT user_id AS userId,kind,usd_cents AS usdCents
    FROM stripe_sandbox_checkout_intents WHERE session_id=?`,
    )
    .bind(checkout.sessionId)
    .first<{ userId: string; kind: string; usdCents: number }>();
  if (
    !intent ||
    !["credits", "shards", "lifetime"].includes(intent.kind) ||
    intent.usdCents !== checkout.amountTotal ||
    !approvedCheckoutPrice(intent.kind as "credits" | "shards" | "lifetime", intent.usdCents)
  )
    throw new Error("Checkout ownership or price mismatch");
  return fulfillBillingPurchase(db, {
    transactionId: `stripe:${checkout.paymentIntentId}`,
    userId: intent.userId,
    kind: intent.kind as "credits" | "shards" | "lifetime",
    usdCents: intent.usdCents,
    now,
  });
}
