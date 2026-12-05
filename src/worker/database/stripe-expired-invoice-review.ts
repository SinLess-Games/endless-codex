import { authenticated, eligible, sessionArgs } from "@/worker/database/authorization";
import { requireReleaseFlags } from "@/worker/database/authorization-release";
import { z } from "zod";
import { retrieveFullSandboxInvoiceRefund } from "@/worker/lib/billing/stripe-expired-invoice-refund";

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

const reviewPageSchema = z.strictObject({
  limit: z.number().int().min(1).max(100).default(25),
  after: z
    .strictObject({
      observedAt: z.number().int().safe().positive(),
      invoiceId: z.string().regex(/^in_[A-Za-z0-9_]{4,120}$/),
    })
    .optional(),
});

type ReviewRecord = ExpiredInvoiceReview & {
  observedAt: number;
  reason: "billing_period_expired";
};

const staff = `SELECT s.user_id ${authenticated}
    JOIN staff_role_assignments a ON a.user_id=s.user_id
      AND a.role IN ('owner','finance') AND a.revoked_at IS NULL
      AND a.granted_at<s.created_at
    ${eligible} AND f.factor_id=s.mfa_verified_factor_id
    AND s.created_at>? ${requireReleaseFlags(["adminConsole", "adminBilling"])}
    LIMIT 1`;

/** Internal sandbox operator inbox. No route or payment mutation.
 * Read the current authority and evidence together on the primary; never
 * expose one's own invoice or reuse cached staff authorization. */
export async function listExpiredSandboxInvoiceReviews(
  db: D1Database,
  token: string,
  input: unknown,
  now: Date,
) {
  const parsed = reviewPageSchema.safeParse(input);
  const args = await sessionArgs(token, now);
  if (!parsed.success || !args) return null;
  const { limit, after } = parsed.data;
  const result = await db
    .withSession("first-primary")
    .prepare(
      `WITH staff AS (${staff})
    SELECT r.invoice_id AS invoiceId,r.subscription_id AS subscriptionId,
      r.user_id AS userId,r.account_id AS accountId,r.payment_intent_id AS paymentIntentId,
      r.plan,r.usd_cents AS usdCents,r.period_start AS periodStart,r.period_end AS periodEnd,
      r.paid_at AS paidAt,r.observed_at AS observedAt,r.reason
    FROM staff LEFT JOIN stripe_sandbox_expired_invoice_reviews r
      ON r.user_id<>staff.user_id
        AND NOT EXISTS(SELECT 1 FROM stripe_sandbox_expired_invoice_resolutions x WHERE x.invoice_id=r.invoice_id)
        AND (? IS NULL OR (r.observed_at,r.invoice_id)>(?,?))
    ORDER BY r.observed_at,r.invoice_id LIMIT ?`,
    )
    .bind(
      ...args,
      args[1] - 300000,
      "adminConsole",
      "adminBilling",
      after?.observedAt ?? null,
      after?.observedAt ?? null,
      after?.invoiceId ?? null,
      limit + 1,
    )
    .all<ReviewRecord | { invoiceId: null }>();
  if (!result.results.length) return null;
  const records = result.results.filter((row): row is ReviewRecord => row.invoiceId !== null);
  const items = records.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    nextCursor:
      records.length > limit && last
        ? { observedAt: last.observedAt, invoiceId: last.invoiceId }
        : null,
  };
}

const resolutionSchema = z.strictObject({
  invoiceId: z.string().regex(/^in_[A-Za-z0-9_]{4,120}$/),
  refundId: z.string().regex(/^re_[A-Za-z0-9_]{4,120}$/),
  reason: z.string().trim().min(1).max(500),
});

/** Close an expired sandbox invoice only after independent verification of an
 * already completed full refund. This does not authorize or issue a refund.
 * Recheck current staff authority after provider I/O in the guarded write.
 * The immutable resolution row is the audit record; no wallet or access changes.
 */
export async function resolveRefundedSandboxInvoiceReview(
  db: D1Database,
  token: string,
  input: unknown,
  options: {
    apiKey: string;
    expectedAccountId: string;
    fetcher?: typeof fetch;
    clock?: () => Date;
  },
) {
  const parsed = resolutionSchema.safeParse(input);
  const clock = options.clock ?? (() => new Date());
  const args = await sessionArgs(token, clock());
  if (!parsed.success || !args) return null;
  const { invoiceId, refundId, reason } = parsed.data;
  const review = await db
    .withSession("first-primary")
    .prepare(
      `WITH staff AS (${staff})
     SELECT r.account_id AS accountId,r.payment_intent_id AS paymentIntentId,r.usd_cents AS usdCents,
       r.paid_at AS paidAt,r.observed_at AS observedAt
     FROM staff JOIN stripe_sandbox_expired_invoice_reviews r ON r.invoice_id=?
     WHERE r.user_id<>staff.user_id AND r.observed_at<=?
       AND NOT EXISTS(SELECT 1 FROM stripe_sandbox_expired_invoice_resolutions x WHERE x.invoice_id=r.invoice_id)`,
    )
    .bind(...args, args[1] - 300000, "adminConsole", "adminBilling", invoiceId, args[1])
    .first<{
      accountId: string;
      paymentIntentId: string;
      usdCents: number;
      paidAt: number;
      observedAt: number;
    }>();
  if (!review || review.accountId !== options.expectedAccountId) return null;
  const verified = await retrieveFullSandboxInvoiceRefund({
    ...options,
    invoiceId,
    refundId,
    paymentIntentId: review.paymentIntentId,
    usdCents: review.usdCents,
  });
  const fresh = await sessionArgs(token, clock());
  if (
    !fresh ||
    fresh[1] < args[1] ||
    verified.refundCreatedAt < review.paidAt ||
    verified.refundCreatedAt > fresh[1]
  )
    return null;
  const result = await db
    .withSession("first-primary")
    .prepare(
      `WITH staff AS (${staff})
    INSERT INTO stripe_sandbox_expired_invoice_resolutions
      (invoice_id,refund_id,charge_id,payment_intent_id,actor_id,usd_cents,refund_created_at,resolved_at,reason)
    SELECT r.invoice_id,?,?,r.payment_intent_id,staff.user_id,r.usd_cents,?,?,?
    FROM staff JOIN stripe_sandbox_expired_invoice_reviews r ON r.invoice_id=?
    WHERE r.user_id<>staff.user_id AND r.account_id=? AND r.payment_intent_id=? AND r.usd_cents=?
      AND r.paid_at<=? AND r.observed_at<=?
    ON CONFLICT DO NOTHING RETURNING invoice_id AS invoiceId,refund_id AS refundId,resolved_at AS resolvedAt`,
    )
    .bind(
      ...fresh,
      fresh[1] - 300000,
      "adminConsole",
      "adminBilling",
      verified.refundId,
      verified.chargeId,
      verified.refundCreatedAt,
      fresh[1],
      reason,
      invoiceId,
      review.accountId,
      verified.paymentIntentId,
      verified.usdCents,
      verified.refundCreatedAt,
      fresh[1],
    )
    .first<{ invoiceId: string; refundId: string; resolvedAt: number }>();
  return result;
}
