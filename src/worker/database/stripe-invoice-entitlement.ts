import {
  hasExpiredSandboxInvoiceReview,
  recordExpiredSandboxInvoiceReview,
} from "@/worker/database/stripe-expired-invoice-review";
import { reactivateLateSandboxInvoice } from "@/worker/database/stripe-late-invoice-reactivation";
import { recoverBillingSubscription } from "@/worker/database/billing-recovery";
import { applyVerifiedSandboxInvoiceTransition } from "@/worker/database/stripe-invoice-transitions";
import type { verifySandboxSubscriptionInvoiceEvent } from "@/worker/lib/billing/stripe-subscription-invoice-event";

type Invoice = Awaited<ReturnType<typeof verifySandboxSubscriptionInvoiceEvent>>;

export async function applySandboxInvoiceEntitlement(
  db: D1Database,
  invoice: Invoice,
  eventType: "invoice.paid" | "invoice.payment_failed",
  eventCreatedAt: number,
) {
  const { invoiceId, subscriptionId, userId, periodStart, periodEnd, paidAt } = invoice;
  const transition = { invoiceId, subscriptionId, userId, periodStart, periodEnd };
  const recoveryId = `stripe-invoice:${invoiceId}`;
  if (invoice.alreadyPaid) {
    if (paidAt === null || invoice.paymentIntentId === null)
      throw new Error("Missing confirmed Stripe payment evidence");
    const review = {
      ...transition,
      plan: invoice.plan,
      accountId: invoice.accountId,
      paymentIntentId: invoice.paymentIntentId,
      usdCents: invoice.usdCents,
      paidAt,
    };
    const observedAt = Math.max(Date.now(), paidAt);
    const settled = () =>
      db
        .prepare(
          `SELECT 1 FROM stripe_sandbox_invoice_transitions
           WHERE invoice_id=? AND subscription_id=? AND user_id=? AND kind='paid'
             AND period_start=? AND period_end=?
         UNION ALL
         SELECT 1 FROM billing_recoveries
           WHERE event_id=? AND user_id=? AND previous_paid_until=?
             AND new_paid_until=? AND recovered_at=?
         UNION ALL
         SELECT 1 FROM stripe_sandbox_late_invoice_reactivations
           WHERE invoice_id=? AND subscription_id=? AND user_id=? AND plan=?
             AND period_start=? AND period_end=? AND paid_at=?`,
        )
        .bind(
          invoiceId,
          subscriptionId,
          userId,
          periodStart,
          periodEnd,
          recoveryId,
          userId,
          periodStart,
          periodEnd,
          paidAt,
          invoiceId,
          subscriptionId,
          userId,
          invoice.plan,
          periodStart,
          periodEnd,
          paidAt,
        )
        .first();
    if ((await settled()) || (await hasExpiredSandboxInvoiceReview(db, review))) return;
    if (eventType === "invoice.payment_failed")
      throw new Error(
        "Wait for the paid invoice to finish before acknowledging superseded failure",
      );
    if (observedAt >= periodEnd) {
      const recorded = await recordExpiredSandboxInvoiceReview(db, review, observedAt);
      if (recorded.recorded) return recorded.created ? "expired_invoice_review_queued" : undefined;
      if (await settled()) return;
      throw new Error("Expired invoice review could not be recorded");
    }

    const current = await db
      .prepare(
        "SELECT plan,paid_until AS paidUntil,grace_until AS graceUntil FROM billing_entitlements WHERE user_id=?",
      )
      .bind(userId)
      .first<{ plan: string; paidUntil: number | null; graceUntil: number | null }>();
    if (current && current.graceUntil !== null && current.paidUntil === periodStart) {
      if (current.plan !== invoice.plan) throw new Error("Recovery plan mismatch");
      const failure = await db
        .prepare(
          "SELECT 1 FROM stripe_sandbox_invoice_transitions WHERE subscription_id=? AND user_id=? AND kind='failed' AND period_start=? AND period_end=? LIMIT 1",
        )
        .bind(subscriptionId, userId, periodStart, periodEnd)
        .first();
      if (!failure) throw new Error("Grace must belong to the same verified subscription period");
      if (paidAt >= current.graceUntil) {
        await reactivateLateSandboxInvoice(db, {
          ...transition,
          plan: invoice.plan,
          graceUntil: current.graceUntil,
          paidAt,
          observedAt,
        });
        return;
      }
      // A mid-grace payment restores eligible missed grants in the same transaction.
      // This uses the invoice ID, not a delivery ID, to deduplicate settlement.
      await recoverBillingSubscription(db, {
        eventId: recoveryId,
        userId,
        previousPaidUntil: periodStart,
        recoveredAt: paidAt,
        newPaidUntil: periodEnd,
      });
      return;
    }
    // Another delivery may have atomically renewed the account after the
    // first evidence read, but before this request read its entitlement.
    if (await settled()) return;
    await applyVerifiedSandboxInvoiceTransition(db, {
      ...transition,
      kind: "paid",
      processedAt: paidAt,
    });
    return;
  }
  if (eventType !== "invoice.payment_failed" || invoice.finalizedAt === null)
    throw new Error("Unpaid or unfinalized Stripe invoice");
  await applyVerifiedSandboxInvoiceTransition(db, {
    ...transition,
    kind: "failed",
    // Stripe test clocks can finalize future invoices while stamping webhook
    // delivery with wall time. The verified invoice anchors billing chronology.
    processedAt: Math.max(eventCreatedAt, invoice.finalizedAt),
    requireCurrentFailure: true,
  });
}
