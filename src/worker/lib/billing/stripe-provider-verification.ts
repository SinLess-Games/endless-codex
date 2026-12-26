import { isStripeSandboxSecretKey } from "@/worker/lib/billing/stripe-sandbox-key";
import { z } from "zod";

const accountSchema = z.object({ id: z.string().regex(/^acct_[A-Za-z0-9]+$/) });
const checkoutSchema = z.object({
  id: z.string().regex(/^cs_test_[A-Za-z0-9_]+$/),
  object: z.literal("checkout.session"),
  livemode: z.literal(false),
  mode: z.literal("payment"),
  payment_status: z.literal("paid"),
  currency: z.literal("usd"),
  amount_total: z.number().int().positive(),
  payment_intent: z.string().regex(/^pi_[A-Za-z0-9_]+$/),
});

/** Fetch from Stripe, not from event payload. Direct-account events often lack
 * event.account, so /v1/account binds the test key to the expected account.
 */
export async function retrieveVerifiedSandboxCheckout(input: {
  apiKey: string;
  expectedAccountId: string;
  sessionId: string;
  fetcher?: typeof fetch;
}) {
  const { apiKey, expectedAccountId, sessionId, fetcher = fetch } = input;
  if (
    !isStripeSandboxSecretKey(apiKey) ||
    !/^acct_[A-Za-z0-9]+$/.test(expectedAccountId) ||
    !/^cs_test_[A-Za-z0-9_]+$/.test(sessionId)
  )
    throw new Error("Invalid sandbox verification configuration");
  const get = async (path: string) => {
    const response = await fetcher(`https://api.stripe.com/v1/${path}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) throw new Error("Stripe verification unavailable");
    return response.json() as Promise<unknown>;
  };
  const account = accountSchema.parse(await get("account"));
  if (account.id !== expectedAccountId) throw new Error("Wrong Stripe account");
  const session = checkoutSchema.parse(await get(`checkout/sessions/${sessionId}`));
  if (session.id !== sessionId) throw new Error("Stripe session mismatch");
  return {
    sessionId: session.id,
    paymentIntentId: session.payment_intent,
    accountId: account.id,
    livemode: session.livemode,
    paymentStatus: session.payment_status,
    currency: session.currency,
    amountTotal: session.amount_total,
  };
}
