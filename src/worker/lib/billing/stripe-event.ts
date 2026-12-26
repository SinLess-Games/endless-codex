import { z } from "zod";

const stripeEventSchema = z
  .strictObject({
    id: z.string().regex(/^evt_[a-zA-Z0-9_]{4,120}$/),
    object: z.literal("event"),
    livemode: z.literal(false),
    type: z.string().min(1).max(128),
    created: z.number().int().safe().positive(),
    data: z.object({ object: z.object({ id: z.string().min(1) }).passthrough() }).passthrough(),
  })
  .passthrough();

/** Parse only authenticated sandbox events; never infer a wallet owner from metadata. */
export function parseSandboxStripeEvent(body: string) {
  try {
    return stripeEventSchema.safeParse(JSON.parse(body) as unknown);
  } catch {
    return stripeEventSchema.safeParse(null);
  }
}

function canonicalStripeJson(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonicalStripeJson).join(",") + "]";
  if (value !== null && typeof value === "object") {
    const object = value as Record<string, unknown>;
    return (
      "{" +
      Object.keys(object)
        .sort()
        .map((key) => JSON.stringify(key) + ":" + canonicalStripeJson(object[key]))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
}

/**
 * Fingerprint the authenticated event snapshot, not its delivery envelope.
 * Stripe can change pending_webhooks when it resends the same event. Raw bytes
 * are still mandatory for signature verification before this function runs.
 */
export async function stripeEventDigest(event: z.infer<typeof stripeEventSchema>) {
  const semantic = Object.fromEntries(
    Object.entries(event).filter(([key]) => key !== "pending_webhooks"),
  );
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalStripeJson(semantic))),
  );
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
