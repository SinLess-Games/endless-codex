import { describe, expect, it } from "vitest";
import { parseSandboxStripeEvent, stripeEventDigest } from "@/worker/lib/billing/stripe-event";

const event = {
  id: "evt_12345",
  object: "event",
  livemode: false,
  type: "checkout.session.completed",
  created: 1800000000,
  data: { object: { id: "cs_test_123" } },
};

describe("sandbox Stripe event parsing", () => {
  it("accepts a well-formed sandbox event", () => {
    expect(parseSandboxStripeEvent(JSON.stringify(event)).success).toBe(true);
  });
  it("rejects live events and invalid event envelopes", () => {
    expect(parseSandboxStripeEvent(JSON.stringify({ ...event, livemode: true })).success).toBe(
      false,
    );
    expect(parseSandboxStripeEvent(JSON.stringify({ ...event, id: "bad" })).success).toBe(false);
    expect(parseSandboxStripeEvent("not json").success).toBe(false);
  });
  it("gives Stripe redeliveries the same digest despite pending count or JSON order", async () => {
    const initial = {
      ...event,
      data: { object: { id: "cs_test_123", mode: "payment" } },
      pending_webhooks: 1,
    };
    const repeat = {
      pending_webhooks: 2,
      ...event,
      data: { object: { mode: "payment", id: "cs_test_123" } },
    };
    expect(await stripeEventDigest(initial)).toBe(await stripeEventDigest(repeat));
  });
  it("does not treat an altered event snapshot as a duplicate", async () => {
    const original = await stripeEventDigest(event);
    expect(await stripeEventDigest({ ...event, created: event.created + 1 })).not.toBe(original);
    expect(
      await stripeEventDigest({ ...event, data: { object: { id: "cs_test_other" } } }),
    ).not.toBe(original);
  });
});
