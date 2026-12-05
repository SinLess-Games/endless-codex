import { describe, expect, it, vi } from "vitest";
import { retrieveSandboxSubscriptionInvoice } from "@/worker/lib/billing/stripe-subscription-verification";
const base = {
  apiKey: "sk_test_example",
  expectedAccountId: "acct_expected",
  invoiceId: "in_example",
};
const invoice = {
  id: "in_example",
  object: "invoice",
  livemode: false,
  status: "paid",
  paid: true,
  paid_out_of_band: false,
  collection_method: "charge_automatically",
  amount_paid: 999,
  payment_intent: "pi_example",
  attempted: true,
  attempt_count: 1,
  billing_reason: "subscription_cycle",
  status_transitions: { paid_at: 1790000010, finalized_at: 1790000000 },
  currency: "usd",
  subscription: "sub_example",
  customer: "cus_example",
  lines: {
    has_more: false,
    data: [
      {
        id: "il_example",
        type: "subscription",
        proration: false,
        quantity: 1,
        amount: 999,
        price: {
          currency: "usd",
          unit_amount: 999,
          recurring: { interval: "month", interval_count: 1 },
        },
        subscription: "sub_example",
        period: { start: 1790000000, end: 1792600000 },
      },
    ],
  },
};
const fetcher = (owner = "acct_expected", data: unknown = invoice) =>
  vi.fn(async (url: string) => Response.json(url.endsWith("/account") ? { id: owner } : data));
describe("Stripe subscription invoice evidence", () => {
  it("retrieves sandbox account and paid invoice", async () => {
    const fetch = fetcher();
    expect(
      await retrieveSandboxSubscriptionInvoice({
        ...base,
        fetcher: fetch as typeof globalThis.fetch,
      }),
    ).toMatchObject({ id: "in_example", status: "paid", accountId: "acct_expected" });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("rejects an unexpected Stripe account before fetching the invoice", async () => {
    const fetch = fetcher("acct_other");
    await expect(
      retrieveSandboxSubscriptionInvoice({ ...base, fetcher: fetch as typeof globalThis.fetch }),
    ).rejects.toThrow("Wrong Stripe account");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("rejects live-mode and mismatched invoice identity", async () => {
    for (const patch of [{ livemode: true }, { id: "in_other" }]) {
      await expect(
        retrieveSandboxSubscriptionInvoice({
          ...base,
          fetcher: fetcher("acct_expected", { ...invoice, ...patch }) as typeof globalThis.fetch,
        }),
      ).rejects.toThrow();
    }
  });
  it("distinguishes failed payment from a paid renewal without granting access", async () => {
    const result = await retrieveSandboxSubscriptionInvoice({
      ...base,
      fetcher: fetcher("acct_expected", {
        ...invoice,
        status: "open",
        paid: false,
        amount_paid: 0,
        status_transitions: { paid_at: null, finalized_at: 1790000000 },
      }) as typeof globalThis.fetch,
    });
    expect(result.status).toBe("open");
    expect(result.paid).toBe(false);
  });
});
