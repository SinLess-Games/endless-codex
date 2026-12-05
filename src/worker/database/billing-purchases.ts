import { billingPolicy } from "@/shared/constants/billing-policy";

type PurchaseInput = {
  transactionId: string;
  userId: string;
  kind: "credits" | "shards" | "lifetime";
  usdCents: number;
  now: Date;
};

// Internal only: callers must verify payment, ownership, environment and
// product independently. Recurring-to-lifetime upgrades are deliberately blocked
// until provider cancellation and proration are implemented.
export async function fulfillBillingPurchase(db: D1Database, input: PurchaseInput) {
  const { transactionId, userId, kind, usdCents, now } = input;
  if (
    !transactionId ||
    transactionId.length > 128 ||
    !userId ||
    !Number.isSafeInteger(usdCents) ||
    !Number.isSafeInteger(now.getTime()) ||
    now.getTime() <= 0
  )
    throw new RangeError("Invalid purchase");
  let units: number | undefined;
  if (kind === "credits" && billingPolicy.aiCreditPackUsdCents.some((price) => price === usdCents))
    units = usdCents * 10;
  if (kind === "shards")
    units = billingPolicy.shardPacks.find((pack) => pack.usdCents === usdCents)?.shards;
  if (kind === "lifetime" && usdCents === billingPolicy.subscriptionUsdCents.lifetime)
    units = billingPolicy.lifetimeCredits;
  if (units === undefined) throw new RangeError("Unknown purchase price");
  const [insert, read] = await db
    .batch<{ transactionId: string }>([
      db
        .prepare(
          "INSERT INTO billing_wallets(user_id,daily_period) VALUES (?,'') ON CONFLICT(user_id) DO NOTHING",
        )
        .bind(userId),
      db
        .prepare(
          "INSERT INTO billing_purchases(transaction_id,user_id,kind,usd_cents,units,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(transaction_id) DO NOTHING RETURNING transaction_id",
        )
        .bind(transactionId, userId, kind, usdCents, units, now.getTime()),
      db
        .prepare(
          "SELECT transaction_id AS transactionId FROM billing_purchases WHERE transaction_id=? AND user_id=? AND kind=? AND usd_cents=? AND units=?",
        )
        .bind(transactionId, userId, kind, usdCents, units),
    ])
    .then((results) => [results[1], results[2]]);
  if (!read.results.length) throw new Error("Purchase idempotency conflict");
  return { created: insert.results.length === 1, units };
}
