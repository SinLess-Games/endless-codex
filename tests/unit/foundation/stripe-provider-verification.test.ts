import { describe, expect, it, vi } from "vitest";
import { retrieveVerifiedSandboxCheckout } from "@/worker/lib/billing/stripe-provider-verification";
const base = {
  apiKey: "sk_test_placeholder",
  expectedAccountId: "acct_expected",
  sessionId: "cs_test_123456",
};
const session = {
  id: "cs_test_123456",
  object: "checkout.session",
  livemode: false,
  mode: "payment",
  payment_status: "paid",
  currency: "usd",
  amount_total: 500,
  payment_intent: "pi_123456",
};
function mockFetch(accountId = "acct_expected", checkout = session) {
  return vi.fn(async (url: string) =>
    Response.json(url.endsWith("/account") ? { id: accountId } : checkout),
  );
}
describe("provider-verified Stripe sandbox checkout", () => {
  it("retrieves the account and session instead of trusting the webhook payload", async () => {
    const fetcher = mockFetch();
    expect(
      await retrieveVerifiedSandboxCheckout({ ...base, fetcher: fetcher as typeof fetch }),
    ).toMatchObject({
      accountId: "acct_expected",
      paymentStatus: "paid",
      amountTotal: 500,
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("rejects another account before requesting a checkout", async () => {
    const fetcher = mockFetch("acct_other");
    await expect(
      retrieveVerifiedSandboxCheckout({ ...base, fetcher: fetcher as typeof fetch }),
    ).rejects.toThrow("Wrong Stripe account");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("rejects unpaid, live, or subscription sessions", async () => {
    for (const patch of [
      { payment_status: "unpaid" },
      { livemode: true },
      { mode: "subscription" },
    ]) {
      await expect(
        retrieveVerifiedSandboxCheckout({
          ...base,
          fetcher: mockFetch("acct_expected", { ...session, ...patch }) as typeof fetch,
        }),
      ).rejects.toThrow();
    }
  });
});
