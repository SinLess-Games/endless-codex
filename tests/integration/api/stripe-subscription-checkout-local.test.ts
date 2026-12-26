import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { recordStripeCheckoutIntent } from "@/worker/database/stripe-checkout-intents";
import { bindVerifiedSandboxSubscriptionCheckout } from "@/worker/lib/billing/stripe-subscription-checkout";

const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const stamp = 1800000000000;
const session = {
  id: "cs_test_subscription_1234",
  object: "checkout.session",
  livemode: false,
  mode: "subscription",
  status: "complete",
  payment_status: "paid",
  currency: "usd",
  amount_total: 999,
  subscription: "sub_subscription_1234",
  customer: "cus_subscription_1234",
  client_reference_id: "user_one",
};
const fetcher = (accountId = "acct_expected", overrides: Record<string, unknown> = {}) =>
  vi.fn(async (url: string) =>
    Response.json(url.endsWith("/account") ? { id: accountId } : { ...session, ...overrides }),
  );

describe("verified subscription Checkout ownership in isolated D1", () => {
  let mf: InstanceType<typeof Miniflare>;
  let db: D1Database;
  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        host: "127.0.0.1",
        port: 0,
        cf: false,
        workers: [
          {
            name: "subscription-ownership-local",
            modules: true,
            script: "export default { fetch() { return new Response('local'); } }",
            compatibilityDate: "2025-10-08",
            d1Databases: { DB: "subscription-ownership-isolated" },
            outboundService: () => {
              throw new Error("Outbound network forbidden");
            },
          },
        ],
      }),
    );
    db = await mf.getD1Database("DB");
    await db.prepare("CREATE TABLE users(id TEXT PRIMARY KEY NOT NULL)").run();
    await db.prepare("INSERT INTO users(id) VALUES ('user_one'),('user_two')").run();
    for (const name of [
      "0048_stripe_sandbox_checkout_intents.sql",
      "0049_stripe_sandbox_subscription_ownership.sql",
    ]) {
      const sql = readFileSync(new URL(`../../../migrations/${name}`, import.meta.url), "utf8");
      await db.batch(
        sql
          .split("--> statement-breakpoint")
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => db.prepare(part)),
      );
    }
    await recordStripeCheckoutIntent(db, {
      checkoutSessionId: session.id,
      userId: "user_one",
      kind: "monthly",
      usdCents: 999,
      createdAt: stamp,
    });
  });
  afterAll(async () => {
    await mf?.dispose();
  });
  const bind = (fetch: ReturnType<typeof fetcher>) =>
    bindVerifiedSandboxSubscriptionCheckout({
      db,
      apiKey: "sk_test_example",
      expectedAccountId: "acct_expected",
      sessionId: session.id,
      createdAt: stamp,
      fetcher: fetch as typeof globalThis.fetch,
    });
  it("binds independently fetched paid Checkout exactly once", async () => {
    const fetch = fetcher();
    expect(await bind(fetch)).toEqual({ created: true });
    expect(await bind(fetch)).toEqual({ created: false });
    expect(fetch).toHaveBeenCalledTimes(4);
  });
  it("rejects wrong account, owner, amount, and incomplete Checkout", async () => {
    await expect(bind(fetcher("acct_other"))).rejects.toThrow();
    for (const patch of [
      { client_reference_id: "user_two" },
      { amount_total: 1000 },
      { status: "open" },
      { payment_status: "unpaid" },
      { livemode: true },
    ])
      await expect(bind(fetcher("acct_expected", patch))).rejects.toThrow();
  });
  it("rejects reassignment to another subscription or customer", async () => {
    await expect(
      bind(fetcher("acct_expected", { subscription: "sub_other_1234" })),
    ).rejects.toThrow();
    await expect(bind(fetcher("acct_expected", { customer: "cus_other_1234" }))).rejects.toThrow();
  });
});
