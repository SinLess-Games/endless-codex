import { describe, expect, it, vi } from "vitest";
import {
  approvedCheckoutPrice,
  createSandboxCheckoutSession,
} from "@/worker/lib/billing/stripe-checkout";

describe("Stripe sandbox checkout catalog", () => {
  it("rejects arbitrary amounts", () => {
    expect(approvedCheckoutPrice("monthly", 999)).toBe(true);
    expect(approvedCheckoutPrice("monthly", 1)).toBe(false);
    expect(approvedCheckoutPrice("credits", 500)).toBe(true);
    expect(approvedCheckoutPrice("shards", 500)).toBe(true);
    expect(approvedCheckoutPrice("shards", 501)).toBe(false);
  });
  it("creates a hosted test-mode subscription with trusted price", async () => {
    const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
      const body = init.body as URLSearchParams;
      expect(body.get("mode")).toBe("subscription");
      expect(body.get("line_items[0][price_data][unit_amount]")).toBe("999");
      expect(body.get("line_items[0][price_data][recurring][interval]")).toBe("month");
      expect(init.headers).toMatchObject({ "Idempotency-Key": "checkout_1234567890123456" });
      return Response.json({ id: "cs_test_123456", url: "https://checkout.stripe.com/c/test" });
    });
    const result = await createSandboxCheckoutSession({
      apiKey: "rk_test_example",
      kind: "monthly",
      usdCents: 999,
      origin: "https://endless-codex.com",
      userId: "user_test",
      idempotencyKey: "checkout_1234567890123456",
      fetcher: fetcher as typeof fetch,
    });
    expect(result.id).toBe("cs_test_123456");
    expect(fetcher).toHaveBeenCalledOnce();
  });
  it("never calls Stripe with live keys or unapproved prices", async () => {
    const fetcher = vi.fn();
    await expect(
      createSandboxCheckoutSession({
        apiKey: "sk_live_bad",
        kind: "credits",
        usdCents: 999,
        origin: "https://endless-codex.com",
        userId: "u",
        idempotencyKey: "checkout_1234567890123456",
        fetcher,
      }),
    ).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
