import { retrieveSandboxSubscriptionInvoice } from "@/worker/lib/billing/stripe-subscription-verification";

/** Verify against Stripe and the original checkout. Never trust webhook invoice fields. */
export async function verifySandboxSubscriptionInvoiceEvent(input: {
  db: D1Database;
  apiKey: string;
  expectedAccountId: string;
  invoiceId: string;
  eventType: "invoice.paid" | "invoice.payment_failed";
  fetcher?: typeof fetch;
}) {
  const { db, apiKey, expectedAccountId, invoiceId, eventType, fetcher } = input;
  const invoice = await retrieveSandboxSubscriptionInvoice({
    apiKey,
    expectedAccountId,
    invoiceId,
    fetcher,
  });
  const owner = await db
    .prepare(
      `SELECT user_id AS userId,plan,customer_id AS customerId,usd_cents AS usdCents
    FROM stripe_sandbox_subscription_ownership WHERE subscription_id=?`,
    )
    .bind(invoice.subscription)
    .first<{ userId: string; plan: "monthly" | "annual"; customerId: string; usdCents: number }>();
  if (!owner || owner.customerId !== invoice.customer)
    throw new Error("Invoice subscription ownership mismatch");
  if (
    invoice.priceAmount !== owner.usdCents ||
    invoice.priceInterval !== (owner.plan === "monthly" ? "month" : "year")
  )
    throw new Error("Invoice price does not match checkout");
  if (invoice.paid && (invoice.amount_paid !== owner.usdCents || invoice.payment_intent === null))
    throw new Error("Expected a full Stripe payment for the approved amount");
  if (
    eventType === "invoice.paid" &&
    (invoice.status !== "paid" || !invoice.paid || invoice.paidAt === null)
  )
    throw new Error("Invoice is not paid");
  const alreadyPaid = invoice.status === "paid" && invoice.paid && invoice.paidAt !== null;
  if (
    eventType === "invoice.payment_failed" &&
    !alreadyPaid &&
    (invoice.status !== "open" || invoice.paid || !invoice.attempted || invoice.attempt_count < 1)
  )
    throw new Error("Invoice is not an attempted failed payment");
  return {
    userId: owner.userId,
    plan: owner.plan,
    invoiceId: invoice.id,
    subscriptionId: invoice.subscription,
    status: invoice.status,
    alreadyPaid,
    paidAt: invoice.paidAt,
    accountId: invoice.accountId,
    paymentIntentId: invoice.payment_intent,
    usdCents: owner.usdCents,
    finalizedAt: invoice.finalizedAt,
    periodStart: invoice.periodStart,
    periodEnd: invoice.periodEnd,
  };
}
