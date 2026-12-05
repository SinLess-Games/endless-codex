type LateInvoice = {
  invoiceId: string;
  subscriptionId: string;
  userId: string;
  plan: "monthly" | "annual";
  periodStart: number;
  periodEnd: number;
  graceUntil: number;
  paidAt: number;
  observedAt: number;
};

/** A verified post-grace payment extends only its unexpired paid window.
 * The trigger compares and updates the entitlement in the same transaction.
 */
export async function reactivateLateSandboxInvoice(db: D1Database, input: LateInvoice) {
  const {
    invoiceId,
    subscriptionId,
    userId,
    plan,
    periodStart,
    periodEnd,
    graceUntil,
    paidAt,
    observedAt,
  } = input;
  if (
    ![periodStart, periodEnd, graceUntil, paidAt, observedAt].every(Number.isSafeInteger) ||
    paidAt < graceUntil ||
    observedAt < paidAt ||
    observedAt >= periodEnd
  )
    throw new Error("Late invoice has no remaining paid period");
  const [insert, matches] = await db.batch([
    db
      .prepare(
        `INSERT INTO stripe_sandbox_late_invoice_reactivations
         (invoice_id,subscription_id,user_id,plan,period_start,period_end,grace_until,paid_at,observed_at)
       VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(invoice_id) DO NOTHING RETURNING invoice_id`,
      )
      .bind(
        invoiceId,
        subscriptionId,
        userId,
        plan,
        periodStart,
        periodEnd,
        graceUntil,
        paidAt,
        observedAt,
      ),
    db
      .prepare(
        `SELECT 1 FROM stripe_sandbox_late_invoice_reactivations
       WHERE invoice_id=? AND subscription_id=? AND user_id=? AND plan=?
         AND period_start=? AND period_end=? AND grace_until=? AND paid_at=?`,
      )
      .bind(invoiceId, subscriptionId, userId, plan, periodStart, periodEnd, graceUntil, paidAt),
  ]);
  if (matches.results.length !== 1) throw new Error("Late invoice replay conflict");
  return { created: insert.results.length === 1 };
}
