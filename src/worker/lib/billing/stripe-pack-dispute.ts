import { z } from "zod";
import { isStripeSandboxSecretKey } from "@/worker/lib/billing/stripe-sandbox-key";
import { approvedCheckoutPrice } from "@/worker/lib/billing/stripe-checkout";

const disputeId = z.string().regex(/^du_[A-Za-z0-9_]{4,120}$/);
const chargeId = z.string().regex(/^ch_[A-Za-z0-9_]{4,120}$/);
const paymentIntentId = z.string().regex(/^pi_[A-Za-z0-9_]{4,120}$/);
const accountId = z.string().regex(/^acct_[A-Za-z0-9_]{4,120}$/);
const cents = z.number().int().safe().positive();
const disputeSchema = z.object({
  id: disputeId,
  object: z.literal("dispute"),
  livemode: z.literal(false),
  status: z.enum(["needs_response", "under_review", "won", "lost"]),
  reason: z.string().regex(/^[a-z_]{1,64}$/),
  charge: chargeId,
  payment_intent: paymentIntentId,
  currency: z.literal("usd"),
  amount: cents,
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
  paid: z.literal(true),
  captured: z.literal(true),
  disputed: z.literal(true),
  refunded: z.literal(false),
  amount_refunded: z.literal(0),
  invoice: z.null(),
  currency: z.literal("usd"),
  amount: cents,
  amount_captured: cents,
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

/** Full-pack disputes only. Fetch current Stripe state rather than applying
 * stale event payloads. The D1 trigger atomically records evidence and any
 * approved reversal/restriction. Never submit provider evidence or issue funds.
 */
export async function applyVerifiedSandboxPackDispute(input: {
  db: D1Database;
  apiKey: string;
  expectedAccountId: string;
  disputeId: string;
  fetcher?: typeof fetch;
  signal?: AbortSignal;
  clock?: () => Date;
}) {
  const {
    db,
    apiKey,
    expectedAccountId,
    disputeId: id,
    fetcher = fetch,
    signal,
    clock = () => new Date(),
  } = input;
  if (
    !isStripeSandboxSecretKey(apiKey) ||
    !accountId.safeParse(expectedAccountId).success ||
    !disputeId.safeParse(id).success
  )
    throw new Error("Invalid sandbox dispute configuration");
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
    const dispute = disputeSchema.parse(await get("disputes/" + id));
    if (dispute.id !== id) throw new Error("Dispute mismatch");
    const charge = chargeSchema.parse(await get("charges/" + dispute.charge));
    if (
      charge.id !== dispute.charge ||
      charge.payment_intent !== dispute.payment_intent ||
      charge.amount !== dispute.amount ||
      charge.amount_captured !== dispute.amount
    )
      throw new Error("Full dispute mismatch");
    const query = new URLSearchParams({ payment_intent: dispute.payment_intent, limit: "2" });
    const {
      data: [checkout],
    } = checkoutSchema.parse(await get("checkout/sessions?" + query));
    if (
      checkout.payment_intent !== dispute.payment_intent ||
      checkout.amount_total !== dispute.amount
    )
      throw new Error("Checkout mismatch");
    const transactionId = "stripe:" + dispute.payment_intent;
    const purchase = await db
      .withSession("first-primary")
      .prepare(
        `SELECT p.kind,p.usd_cents AS usdCents
      FROM billing_purchases p JOIN stripe_sandbox_checkout_intents i
        ON i.user_id=p.user_id AND i.kind=p.kind AND i.usd_cents=p.usd_cents
      WHERE p.transaction_id=? AND i.session_id=? AND p.usd_cents=? AND p.kind IN ('credits','shards')`,
      )
      .bind(transactionId, checkout.id, dispute.amount)
      .first<{ kind: "credits" | "shards"; usdCents: number }>();
    if (!purchase || !approvedCheckoutPrice(purchase.kind, purchase.usdCents))
      throw new Error("No matching pack fulfillment");
    const at = clock().getTime(),
      created = dispute.created * 1000;
    if (!Number.isSafeInteger(at) || created > at) throw new Error("Invalid dispute time");
    signal?.throwIfAborted();
    const row = await db
      .withSession("first-primary")
      .prepare(
        `INSERT INTO stripe_sandbox_pack_disputes
        (dispute_id,status,transaction_id,charge_id,account_id,usd_cents,reason,provider_created_at,observed_at)
        VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(dispute_id,status) DO NOTHING
        RETURNING dispute_id AS id`,
      )
      .bind(
        id,
        dispute.status,
        transactionId,
        charge.id,
        expectedAccountId,
        dispute.amount,
        dispute.reason,
        created,
        at,
      )
      .first<{ id: string }>();
    // An existing observation cannot silently accept a changed reason.
    const evidence = await db
      .withSession("first-primary")
      .prepare("SELECT reason FROM stripe_sandbox_pack_disputes WHERE dispute_id=? AND status=?")
      .bind(id, dispute.status)
      .first<{ reason: string }>();
    if (evidence?.reason !== dispute.reason) throw new Error("Dispute reason mismatch");
    return { created: !!row, status: dispute.status };
  } catch {
    throw new Error("Sandbox pack dispute could not be reconciled");
  }
}
