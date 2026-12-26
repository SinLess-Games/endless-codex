/** Persist only after Stripe account, invoice, owner, status and period have
 * been independently verified. SQLite trigger owns the atomic transition.
 */
export async function applyVerifiedSandboxInvoiceTransition(
  db: D1Database,
  input: {
    invoiceId: string;
    subscriptionId: string;
    userId: string;
    kind: "paid" | "failed";
    periodStart: number;
    periodEnd: number;
    processedAt: number;
    requireCurrentFailure?: boolean;
  },
) {
  const { invoiceId, subscriptionId, userId, kind, periodStart, periodEnd, processedAt } = input;
  const guardFailure = kind === "failed" && input.requireCurrentFailure === true;
  if (
    !/^in_[A-Za-z0-9_]{4,120}$/.test(invoiceId) ||
    !/^sub_[A-Za-z0-9_]{4,120}$/.test(subscriptionId) ||
    !userId ||
    userId.length > 128 ||
    ![periodStart, periodEnd, processedAt].every((x) => Number.isSafeInteger(x) && x > 0) ||
    periodEnd <= periodStart
  )
    throw new RangeError("Invalid verified invoice transition");
  const [insert, read] = await db.batch<{
    invoiceId: string;
    subscriptionId: string;
    userId: string;
    kind: string;
    periodStart: number;
    periodEnd: number;
  }>([
    db
      .prepare(
        `INSERT INTO stripe_sandbox_invoice_transitions(invoice_id,subscription_id,user_id,kind,period_start,period_end,processed_at)
      SELECT ?,?,?,?,?,?,?
      WHERE ?=0 OR EXISTS (
        SELECT 1 FROM billing_entitlements
        WHERE user_id=? AND plan IN ('monthly','annual') AND paid_until=?
          AND plan=(SELECT plan FROM stripe_sandbox_subscription_ownership WHERE subscription_id=? AND user_id=billing_entitlements.user_id)
          AND updated_at<=?
      )
      ON CONFLICT(invoice_id) DO NOTHING RETURNING invoice_id AS invoiceId`,
      )
      .bind(
        invoiceId,
        subscriptionId,
        userId,
        kind,
        periodStart,
        periodEnd,
        processedAt,
        Number(guardFailure),
        userId,
        periodStart,
        subscriptionId,
        processedAt,
      ),
    db
      .prepare(
        `SELECT invoice_id AS invoiceId,subscription_id AS subscriptionId,user_id AS userId,kind,period_start AS periodStart,period_end AS periodEnd FROM stripe_sandbox_invoice_transitions WHERE invoice_id=?`,
      )
      .bind(invoiceId),
  ]);
  const row = read.results[0];
  // Failed initial or stale invoices do not consume the identity of a later payment.
  if (!row && guardFailure) return { created: false };
  if (
    !row ||
    row.invoiceId !== invoiceId ||
    row.subscriptionId !== subscriptionId ||
    row.userId !== userId ||
    (row.kind !== kind && !(guardFailure && row.kind === "paid")) ||
    row.periodStart !== periodStart ||
    row.periodEnd !== periodEnd
  )
    throw new Error("Invoice transition replay conflict");
  return { created: insert.results.length === 1 };
}
