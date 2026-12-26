// Internal full-pack reversal only. The caller must verify the payment
// provider's final refund or chargeback, amount, ownership and environment.
// Partial refunds, lifetime revocation and dispute reinstatements are separate
// workflows and are deliberately not accepted here.
export async function reverseBillingPurchase(
  db: D1Database,
  input: {
    transactionId: string;
    reversalId: string;
    userId: string;
    reason: "refund" | "chargeback";
    usdCents: number;
    now: Date;
  },
) {
  const { transactionId, reversalId, userId, reason, usdCents, now } = input;
  if (
    !transactionId ||
    transactionId.length > 128 ||
    !reversalId ||
    reversalId.length > 128 ||
    !userId ||
    !Number.isSafeInteger(usdCents) ||
    usdCents <= 0 ||
    !Number.isSafeInteger(now.getTime()) ||
    now.getTime() <= 0 ||
    (reason !== "refund" && reason !== "chargeback")
  )
    throw new RangeError("Invalid purchase reversal");
  const [insert, read] = await db.batch<{
    transactionId: string;
    reversalId: string;
    reason: string;
  }>([
    db
      .prepare(
        `INSERT INTO billing_purchase_reversals(transaction_id,reversal_id,reason,created_at)
      SELECT transaction_id,?,?,? FROM billing_purchases
      WHERE transaction_id=? AND user_id=? AND usd_cents=? AND kind IN ('credits','shards')
      ON CONFLICT(transaction_id) DO NOTHING RETURNING transaction_id`,
      )
      .bind(reversalId, reason, now.getTime(), transactionId, userId, usdCents),
    db
      .prepare(
        `SELECT r.transaction_id AS transactionId,r.reversal_id AS reversalId,r.reason
      FROM billing_purchase_reversals r JOIN billing_purchases p ON p.transaction_id=r.transaction_id
      WHERE r.transaction_id=? AND p.user_id=? AND p.usd_cents=?`,
      )
      .bind(transactionId, userId, usdCents),
  ]);
  const row = read.results[0];
  if (!row) throw new Error("Purchase reversal not eligible");
  if (row.reversalId !== reversalId || row.reason !== reason)
    throw new Error("Purchase already reversed");
  return { created: insert.results.length === 1 };
}
