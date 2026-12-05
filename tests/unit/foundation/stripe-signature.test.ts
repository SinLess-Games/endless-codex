import { describe, expect, it } from "vitest";
import { verifyStripeSignature } from "@/worker/lib/billing/stripe-signature";

async function signed(body: string, secret: string, timestamp: number) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${body}`)),
  );
  return `t=${timestamp},v0=${"0".repeat(64)},v1=${Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("")}`;
}

describe("Stripe webhook signature verification", () => {
  const secret = "whsec_test_only";
  const body = '{"id":"evt_test","type":"checkout.session.completed"}';
  const timestamp = 1_800_000_000;
  const now = timestamp * 1000;
  it("accepts the exact signed payload", async () => {
    expect(
      await verifyStripeSignature(body, await signed(body, secret, timestamp), secret, now),
    ).toBe(true);
  });
  it("rejects tampering, wrong secrets and missing signatures", async () => {
    const header = await signed(body, secret, timestamp);
    expect(await verifyStripeSignature(body + " ", header, secret, now)).toBe(false);
    expect(await verifyStripeSignature(body, header, "wrong", now)).toBe(false);
    expect(await verifyStripeSignature(body, null, secret, now)).toBe(false);
    expect(
      await verifyStripeSignature(body, `t=${timestamp},v0=${"0".repeat(64)}`, secret, now),
    ).toBe(false);
  });
  it("rejects stale and future signatures", async () => {
    const header = await signed(body, secret, timestamp);
    expect(await verifyStripeSignature(body, header, secret, now + 301000)).toBe(false);
    expect(await verifyStripeSignature(body, header, secret, now - 301000)).toBe(false);
  });
});
