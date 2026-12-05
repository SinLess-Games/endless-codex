import { isStripeSandboxSecretKey } from "@/worker/lib/billing/stripe-sandbox-key";
import { z } from "zod";

const refundIdSchema = z.string().regex(/^re_[A-Za-z0-9_]{4,120}$/);
const chargeIdSchema = z.string().regex(/^ch_[A-Za-z0-9_]{4,120}$/);
const paymentIntentSchema = z.string().regex(/^pi_[A-Za-z0-9_]{4,120}$/);
const accountSchema = z.string().regex(/^acct_[A-Za-z0-9]{4,120}$/);
const cents = z.number().int().safe().positive();
const refundSchema = z.object({
  id: refundIdSchema,
  object: z.literal("refund"),
  status: z.literal("succeeded"),
  amount: cents,
  currency: z.literal("usd"),
  charge: chargeIdSchema,
  payment_intent: paymentIntentSchema,
  created: z
    .number()
    .int()
    .positive()
    .max(Math.floor(Number.MAX_SAFE_INTEGER / 1000)),
});
const chargeSchema = z.object({
  id: chargeIdSchema,
  object: z.literal("charge"),
  livemode: z.literal(false),
  status: z.literal("succeeded"),
  paid: z.literal(true),
  captured: z.literal(true),
  refunded: z.literal(true),
  disputed: z.literal(false),
  currency: z.literal("usd"),
  amount: cents,
  amount_captured: cents,
  amount_refunded: cents,
  payment_intent: paymentIntentSchema,
  invoice: z.string().regex(/^in_[A-Za-z0-9_]{4,120}$/),
});

/** Read existing provider evidence only. No refund creation, cancellation, or
 * ledger mutations. Narrowly support one successful full sandbox refund. */
export async function retrieveFullSandboxInvoiceRefund(input: {
  apiKey: string;
  expectedAccountId: string;
  invoiceId: string;
  paymentIntentId: string;
  usdCents: number;
  refundId: string;
  fetcher?: typeof fetch;
}) {
  const {
    apiKey,
    expectedAccountId,
    invoiceId,
    paymentIntentId,
    usdCents,
    refundId,
    fetcher = fetch,
  } = input;
  if (
    !isStripeSandboxSecretKey(apiKey) ||
    !accountSchema.safeParse(expectedAccountId).success ||
    !refundIdSchema.safeParse(refundId).success ||
    !paymentIntentSchema.safeParse(paymentIntentId).success ||
    !/^in_[A-Za-z0-9_]{4,120}$/.test(invoiceId) ||
    ![999, 9999].includes(usdCents)
  ) {
    throw new Error("Invalid sandbox refund configuration");
  }
  const get = async (path: string) => {
    const response = await fetcher("https://api.stripe.com/v1/" + path, {
      method: "GET",
      redirect: "error",
      headers: { Authorization: "Bearer " + apiKey, "Stripe-Version": "2024-06-20" },
    });
    if (!response.ok) throw new Error("Stripe refund verification unavailable");
    return response.json() as Promise<unknown>;
  };
  try {
    const account = z.object({ id: accountSchema }).parse(await get("account"));
    if (account.id !== expectedAccountId) throw new Error("account mismatch");
    const refund = refundSchema.parse(await get("refunds/" + refundId));
    if (
      refund.id !== refundId ||
      refund.amount !== usdCents ||
      refund.payment_intent !== paymentIntentId
    )
      throw new Error("refund mismatch");
    const charge = chargeSchema.parse(await get("charges/" + refund.charge));
    if (
      charge.id !== refund.charge ||
      charge.invoice !== invoiceId ||
      charge.payment_intent !== paymentIntentId ||
      charge.amount !== usdCents ||
      charge.amount_captured !== usdCents ||
      charge.amount_refunded !== usdCents
    )
      throw new Error("charge mismatch");
    return {
      refundId: refund.id,
      chargeId: charge.id,
      paymentIntentId,
      usdCents,
      refundCreatedAt: refund.created * 1000,
    };
  } catch {
    throw new Error("Full sandbox invoice refund could not be verified");
  }
}
