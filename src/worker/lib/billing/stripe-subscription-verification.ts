import { isStripeSandboxSecretKey } from "@/worker/lib/billing/stripe-sandbox-key";
import { z } from "zod";

const account = z.object({ id: z.string().regex(/^acct_[A-Za-z0-9]+$/) });
const invoice = z.object({
  id: z.string().regex(/^in_[A-Za-z0-9_]+$/),
  object: z.literal("invoice"),
  livemode: z.literal(false),
  status: z.enum(["paid", "open", "uncollectible", "void", "draft"]),
  paid: z.boolean(),
  paid_out_of_band: z.literal(false),
  collection_method: z.literal("charge_automatically"),
  amount_paid: z.number().int().nonnegative(),
  payment_intent: z
    .string()
    .regex(/^pi_[A-Za-z0-9_]+$/)
    .nullable(),
  attempted: z.boolean(),
  attempt_count: z.number().int().nonnegative(),
  billing_reason: z.enum(["subscription_create", "subscription_cycle"]),
  status_transitions: z.object({
    paid_at: z.number().int().positive().nullable(),
    finalized_at: z.number().int().positive().nullable(),
  }),
  currency: z.literal("usd"),
  subscription: z.string().regex(/^sub_[A-Za-z0-9_]+$/),
  customer: z.string().regex(/^cus_[A-Za-z0-9_]+$/),
  lines: z.object({
    has_more: z.literal(false),
    data: z
      .array(
        z.object({
          id: z.string().min(1),
          type: z.literal("subscription"),
          proration: z.literal(false),
          quantity: z.literal(1),
          amount: z.number().int().positive(),
          price: z.object({
            currency: z.literal("usd"),
            unit_amount: z.number().int().positive(),
            recurring: z.object({
              interval: z.enum(["month", "year"]),
              interval_count: z.literal(1),
            }),
          }),
          subscription: z.string().regex(/^sub_[A-Za-z0-9_]+$/),
          period: z.object({
            start: z.number().int().positive(),
            end: z.number().int().positive(),
          }),
        }),
      )
      .min(1)
      .max(1),
  }),
});

/** Retrieve an unambiguous, non-prorated recurring invoice from Stripe. */
export async function retrieveSandboxSubscriptionInvoice(input: {
  apiKey: string;
  expectedAccountId: string;
  invoiceId: string;
  fetcher?: typeof fetch;
}) {
  const { apiKey, expectedAccountId, invoiceId, fetcher = fetch } = input;
  if (
    !isStripeSandboxSecretKey(apiKey) ||
    !/^acct_[A-Za-z0-9]+$/.test(expectedAccountId) ||
    !/^in_[A-Za-z0-9_]+$/.test(invoiceId)
  )
    throw new Error("Invalid sandbox invoice configuration");
  const get = async (path: string) => {
    const response = await fetcher(`https://api.stripe.com/v1/${path}`, {
      // The verified invoice decoder uses the pre-Basil invoice and line layout.
      headers: { Authorization: `Bearer ${apiKey}`, "Stripe-Version": "2024-06-20" },
    });
    if (!response.ok) throw new Error("Stripe invoice verification unavailable");
    return response.json() as Promise<unknown>;
  };
  const owner = account.parse(await get("account"));
  if (owner.id !== expectedAccountId) throw new Error("Wrong Stripe account");
  const verified = invoice.parse(await get(`invoices/${invoiceId}`));
  if (verified.id !== invoiceId) throw new Error("Invoice identity mismatch");
  const line = verified.lines.data[0];
  if (
    !line ||
    line.subscription !== verified.subscription ||
    line.amount !== line.price.unit_amount ||
    [verified.status_transitions.paid_at, verified.status_transitions.finalized_at].some(
      (time) => time !== null && !Number.isSafeInteger(time * 1000),
    ) ||
    line.period.end <= line.period.start ||
    !Number.isSafeInteger(line.period.end * 1000) ||
    !Number.isSafeInteger(line.period.start * 1000)
  )
    throw new Error("Invalid subscription invoice billing period");
  return {
    ...verified,
    finalizedAt:
      verified.status_transitions.finalized_at === null
        ? null
        : verified.status_transitions.finalized_at * 1000,
    priceAmount: line.price.unit_amount,
    priceInterval: line.price.recurring.interval,
    paidAt:
      verified.status_transitions.paid_at === null
        ? null
        : verified.status_transitions.paid_at * 1000,
    periodStart: line.period.start * 1000,
    periodEnd: line.period.end * 1000,
    accountId: owner.id,
  };
}
