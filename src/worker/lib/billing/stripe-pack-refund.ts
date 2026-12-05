import { z } from "zod";
import { isStripeSandboxSecretKey } from "@/worker/lib/billing/stripe-sandbox-key";
import { approvedCheckoutPrice } from "@/worker/lib/billing/stripe-checkout";
import { reverseBillingPurchase } from "@/worker/database/billing-reversals";

const refundId = z.string().regex(/^re_[A-Za-z0-9_]{4,120}$/);
const chargeId = z.string().regex(/^ch_[A-Za-z0-9_]{4,120}$/);
const paymentIntentId = z.string().regex(/^pi_[A-Za-z0-9_]{4,120}$/);
const accountId = z.string().regex(/^acct_[A-Za-z0-9]{4,120}$/);
const cents = z.number().int().safe().positive();
const refundSchema = z.object({
  id: refundId,
  object: z.literal("refund"),
  status: z.literal("succeeded"),
  currency: z.literal("usd"),
  amount: cents,
  charge: chargeId,
  payment_intent: paymentIntentId,
  created: z
    .number()
    .int()
    .positive()
    .max(Math.floor(Number.MAX_SAFE_INTEGER / 1000)),
});
const chargeSchema = z.object({
  id: chargeId,
  object: z.literal("charge"),
  livemode: z.literal(false),
  status: z.literal("succeeded"),
  currency: z.literal("usd"),
  paid: z.literal(true),
  captured: z.literal(true),
  refunded: z.literal(true),
  disputed: z.literal(false),
  invoice: z.null(),
  amount: cents,
  amount_captured: cents,
  amount_refunded: cents,
  payment_intent: paymentIntentId,
});
const checkoutSchema = z.object({
  object: z.literal("list"),
  has_more: z.literal(false),
  data: z.tuple([
    z.object({
      id: z.string().regex(/^cs_test_[A-Za-z0-9_]{4,120}$/),
      object: z.literal("checkout.session"),
      livemode: z.literal(false),
      mode: z.literal("payment"),
      status: z.literal("complete"),
      payment_status: z.literal("paid"),
      currency: z.literal("usd"),
      amount_total: cents,
      payment_intent: paymentIntentId,
    }),
  ]),
});

/** Verify a completed full refund and its original server-owned Checkout.
 * Never issue refunds or trust event metadata as an account or price.
 * Partial/multiple refunds, invoices and disputes remain reconciliation cases.
 */
export async function applyVerifiedSandboxPackRefund(input: {
  db: D1Database;
  apiKey: string;
  expectedAccountId: string;
  refundId: string;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  clock?: () => Date;
}) {
  const {
    db,
    apiKey,
    expectedAccountId,
    refundId: id,
    fetcher = fetch,
    signal,
    clock = () => new Date(),
  } = input;
  if (
    !isStripeSandboxSecretKey(apiKey) ||
    !accountId.safeParse(expectedAccountId).success ||
    !refundId.safeParse(id).success
  )
    throw new Error("Invalid sandbox refund configuration");
  const get = async (path: string) => {
    signal?.throwIfAborted();
    const response = await fetcher("https://api.stripe.com/v1/" + path, {
      method: "GET",
      redirect: "error",
      signal,
      headers: { Authorization: "Bearer " + apiKey, "Stripe-Version": "2024-06-20" },
    });
    if (!response.ok) throw new Error("Stripe verification unavailable");
    return response.json() as Promise<unknown>;
  };
  try {
    const account = z.object({ id: accountId }).parse(await get("account"));
    if (account.id !== expectedAccountId) throw new Error("Account mismatch");
    const refund = refundSchema.parse(await get("refunds/" + id));
    if (refund.id !== id) throw new Error("Refund mismatch");
    const charge = chargeSchema.parse(await get("charges/" + refund.charge));
    if (
      charge.id !== refund.charge ||
      charge.payment_intent !== refund.payment_intent ||
      charge.amount !== refund.amount ||
      charge.amount_captured !== refund.amount ||
      charge.amount_refunded !== refund.amount
    )
      throw new Error("Full refund mismatch");
    const query = new URLSearchParams({ payment_intent: refund.payment_intent, limit: "2" });
    const {
      data: [checkout],
    } = checkoutSchema.parse(await get("checkout/sessions?" + query));
    if (
      checkout.payment_intent !== refund.payment_intent ||
      checkout.amount_total !== refund.amount
    )
      throw new Error("Checkout mismatch");
    const transactionId = "stripe:" + refund.payment_intent;
    // Both source tables are immutable. Require actual prior fulfillment
    // rather than creating a wallet or debiting an unfulfilled order.
    const purchase = await db
      .withSession("first-primary")
      .prepare(
        `SELECT p.user_id AS userId,p.kind,p.usd_cents AS usdCents
      FROM billing_purchases p JOIN stripe_sandbox_checkout_intents i
        ON i.user_id=p.user_id AND i.kind=p.kind AND i.usd_cents=p.usd_cents
      WHERE p.transaction_id=? AND i.session_id=? AND p.usd_cents=?
        AND p.kind IN ('credits','shards')`,
      )
      .bind(transactionId, checkout.id, refund.amount)
      .first<{ userId: string; kind: "credits" | "shards"; usdCents: number }>();
    if (!purchase || !approvedCheckoutPrice(purchase.kind, purchase.usdCents))
      throw new Error("No matching pack fulfillment");
    const now = clock();
    if (refund.created * 1000 > now.getTime()) throw new Error("Future refund");
    signal?.throwIfAborted();
    return await reverseBillingPurchase(db, {
      transactionId,
      reversalId: "stripe:" + refund.id,
      userId: purchase.userId,
      reason: "refund",
      usdCents: purchase.usdCents,
      now,
    });
  } catch {
    // Provider bodies and database exceptions must never escape the service.
    throw new Error("Sandbox pack refund could not be reconciled");
  }
}
