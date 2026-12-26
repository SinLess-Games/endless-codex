import { isStripeSandboxSecretKey } from "@/worker/lib/billing/stripe-sandbox-key";
import { readLoopbackAuthOrigin } from "@/worker/lib/auth/preview-origin";
import { billingPolicy } from "@/shared/constants/billing-policy";
import { z } from "zod";

export const checkoutRequestSchema = z.strictObject({
  kind: z.enum(["monthly", "annual", "lifetime", "credits", "shards"]),
  usdCents: z.number().int().positive(),
});

export function approvedCheckoutPrice(
  kind: z.infer<typeof checkoutRequestSchema>["kind"],
  usdCents: number,
) {
  if (kind === "monthly" || kind === "annual" || kind === "lifetime")
    return billingPolicy.subscriptionUsdCents[kind] === usdCents;
  if (kind === "credits")
    return billingPolicy.aiCreditPackUsdCents.some((price) => price === usdCents);
  return billingPolicy.shardPacks.some((pack) => pack.usdCents === usdCents);
}

/** Only server-selected catalog values reach Stripe. No client-supplied price IDs or URLs. */
export async function createSandboxCheckoutSession(input: {
  apiKey: string;
  kind: z.infer<typeof checkoutRequestSchema>["kind"];
  usdCents: number;
  origin: string;
  userId: string;
  idempotencyKey: string;
  fetcher?: typeof fetch;
}) {
  const { apiKey, kind, usdCents, origin, userId, idempotencyKey, fetcher = fetch } = input;
  if (
    !isStripeSandboxSecretKey(apiKey) ||
    !approvedCheckoutPrice(kind, usdCents) ||
    (!/^https:\/\//.test(origin) && !readLoopbackAuthOrigin(origin)) ||
    !userId ||
    !/^[A-Za-z0-9_-]{16,128}$/.test(idempotencyKey)
  )
    throw new RangeError("Invalid sandbox checkout configuration");
  const recurring = kind === "monthly" || kind === "annual";
  const body = new URLSearchParams({
    mode: recurring ? "subscription" : "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(usdCents),
    "line_items[0][price_data][product_data][name]": {
      monthly: "Endless Codex Premium Monthly",
      annual: "Endless Codex Premium Annual",
      lifetime: "Endless Codex Lifetime",
      credits: "Endless Codex AI Credits",
      shards: "Endless Codex Astral Shards",
    }[kind],
    success_url: `${origin}/account/billing?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/account/billing?checkout=cancel`,
    client_reference_id: userId,
  });
  if (recurring)
    body.set(
      "line_items[0][price_data][recurring][interval]",
      kind === "monthly" ? "month" : "year",
    );
  const response = await fetcher("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Idempotency-Key": idempotencyKey,
    },
    body,
  });
  if (!response.ok) throw new Error("Stripe sandbox checkout unavailable");
  const result = z
    .object({
      id: z.string().regex(/^cs_test_[A-Za-z0-9_]+$/),
      url: z.string().url().startsWith("https://checkout.stripe.com/"),
    })
    .safeParse(await response.json());
  if (!result.success) throw new Error("Invalid sandbox checkout response");
  return result.data;
}
