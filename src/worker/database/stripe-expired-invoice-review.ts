type ExpiredInvoiceReview = {
  invoiceId: string;
  subscriptionId: string;
  userId: string;
  accountId: string;
  paymentIntentId: string;
  plan: "monthly" | "annual";
  usdCents: number;
  periodStart: number;
  periodEnd: number;
  paidAt: number;
};

function reviewValues(input: ExpiredInvoiceReview) {
  const {
    invoiceId,
    subscriptionId,
    userId,
    accountId,
    paymentIntentId,
    plan,
    usdCents,
    periodStart,
    periodEnd,
    paidAt,
  } = input;
  return [
    invoiceId,
    subscriptionId,
    userId,
    accountId,
    paymentIntentId,
    plan,
    usdCents,
    periodStart,
    periodEnd,
    paidAt,
  ] as const;
}

function matchingReview(db: D1Database, input: ExpiredInvoiceReview) {
  return db
    .prepare(
      `SELECT 1 FROM stripe_sandbox_expired_invoice_reviews
       WHERE invoice_id=? AND subscription_id=? AND user_id=? AND account_id=?
         AND payment_intent_id=? AND plan=? AND usd_cents=? AND period_start=? AND period_end=? AND paid_at=?`,
    )
    .bind(...reviewValues(input));
}

export async function hasExpiredSandboxInvoiceReview(db: D1Database, input: ExpiredInvoiceReview) {
  return Boolean(await matchingReview(db, input).first());
}

/** Send only independently verified, paid invoices here. The guarded insert
 * and readback run in one D1 transaction; an existing fulfillment wins.
 */
export async function recordExpiredSandboxInvoiceReview(
  db: D1Database,
  input: ExpiredInvoiceReview,
  observedAt: number,
) {
  if (
    !Number.isSafeInteger(observedAt) ||
    observedAt < input.periodEnd ||
    observedAt < input.paidAt
  )
    throw new Error("Invoice billing period has not expired");
  const id = input.invoiceId;
  const [insert, match] = await db.batch([
    db
      .prepare(
        `INSERT INTO stripe_sandbox_expired_invoice_reviews
       (invoice_id,subscription_id,user_id,account_id,payment_intent_id,plan,usd_cents,period_start,period_end,paid_at,observed_at)
       SELECT ?,?,?,?,?,?,?,?,?,?,?
       WHERE NOT EXISTS(SELECT 1 FROM stripe_sandbox_invoice_transitions WHERE invoice_id=? AND kind='paid')
         AND NOT EXISTS(SELECT 1 FROM billing_recoveries WHERE event_id=?)
         AND NOT EXISTS(SELECT 1 FROM stripe_sandbox_late_invoice_reactivations WHERE invoice_id=?)
       ON CONFLICT(invoice_id) DO NOTHING RETURNING 1 AS inserted`,
      )
      .bind(...reviewValues(input), observedAt, id, `stripe-invoice:${id}`, id),
    matchingReview(db, input),
  ]);
  return { recorded: match.results.length === 1, created: insert.results.length === 1 };
}
