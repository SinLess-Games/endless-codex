import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fulfillVerifiedSandboxCheckout } from "@/worker/database/stripe-verified-fulfillment";
import { recordStripeCheckoutIntent } from "@/worker/database/stripe-checkout-intents";
const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const verified = {
  sessionId: "cs_test_123456",
  paymentIntentId: "pi_123456",
  accountId: "acct_123456",
  livemode: false,
  paymentStatus: "paid",
  currency: "usd",
  amountTotal: 500,
};
const now = new Date("2026-12-04T12:00:00Z");
describe("offline verified Stripe purchase fulfillment", () => {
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
            name: "stripe-fulfillment",
            modules: true,
            script: "export default { fetch() { return new Response('local'); } }",
            compatibilityDate: "2025-10-08",
            d1Databases: { DB: "stripe-fulfillment-isolated" },
            outboundService: () => {
              throw new Error("Outbound network forbidden");
            },
          },
        ],
      }),
    );
    db = await mf.getD1Database("DB");
    for (const name of [
      "0001_foundation.sql",
      "0039_billing_wallet_foundation.sql",
      "0042_billing_purchases.sql",
      "0048_stripe_sandbox_checkout_intents.sql",
    ]) {
      const sql = readFileSync(new URL(`../../../migrations/${name}`, import.meta.url), "utf8");
      const chunks = name.startsWith("0001")
        ? sql.replace(/^--.*$/gm, "").split(";")
        : sql.split("--> statement-breakpoint");
      await db.batch(
        chunks
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => db.prepare(part)),
      );
    }
    await db
      .prepare(
        "INSERT INTO users(id,display_name) VALUES ('stripe_user_one','One'),('stripe_user_two','Two')",
      )
      .run();
    await recordStripeCheckoutIntent(db, {
      checkoutSessionId: verified.sessionId,
      userId: "stripe_user_one",
      kind: "credits",
      usdCents: 500,
      createdAt: now.getTime(),
    });
  });
  afterAll(async () => {
    await mf?.dispose();
  });
  it("rejects wrong account, environment, payment, amount and unowned session", async () => {
    for (const patch of [
      { accountId: "acct_other" },
      { livemode: true },
      { paymentStatus: "unpaid" },
      { amountTotal: 1000 },
      { sessionId: "cs_test_unknown" },
    ]) {
      await expect(
        fulfillVerifiedSandboxCheckout(db, { ...verified, ...patch }, verified.accountId, now),
      ).rejects.toThrow();
    }
    expect(
      (await db.prepare("SELECT count(*) AS n FROM billing_purchases").first<{ n: number }>())?.n,
    ).toBe(0);
  });
  it("concurrent duplicate deliveries produce one purchase and one wallet grant", async () => {
    const checkout = { ...verified, sessionId: "cs_test_parallel", paymentIntentId: "pi_parallel" };
    await recordStripeCheckoutIntent(db, {
      checkoutSessionId: checkout.sessionId,
      userId: "stripe_user_two",
      kind: "credits",
      usdCents: 500,
      createdAt: now.getTime(),
    });
    const results = await Promise.all(
      Array.from({ length: 12 }, () =>
        fulfillVerifiedSandboxCheckout(db, checkout, verified.accountId, now),
      ),
    );
    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(
      (
        await db
          .prepare("SELECT count(*) AS n FROM billing_purchases WHERE transaction_id=?")
          .bind("stripe:pi_parallel")
          .first<{ n: number }>()
      )?.n,
    ).toBe(1);
    const wallet = await db
      .prepare("SELECT purchased AS purchasedCredits FROM billing_wallets WHERE user_id=?")
      .bind("stripe_user_two")
      .first<{ purchasedCredits: number }>();
    expect(wallet?.purchasedCredits).toBe(5000);
  });
  it("grants exactly once and never changes ownership on retries", async () => {
    expect(
      (await fulfillVerifiedSandboxCheckout(db, verified, verified.accountId, now)).created,
    ).toBe(true);
    expect(
      (await fulfillVerifiedSandboxCheckout(db, verified, verified.accountId, now)).created,
    ).toBe(false);
    const row = await db
      .prepare("SELECT user_id AS userId, units FROM billing_purchases WHERE transaction_id=?")
      .bind(`stripe:${verified.paymentIntentId}`)
      .first<{ userId: string; units: number }>();
    expect(row).toEqual({ userId: "stripe_user_one", units: 5000 });
    expect(
      (
        await db
          .prepare(
            "SELECT count(*) AS n FROM billing_purchases WHERE transaction_id='stripe:pi_123456'",
          )
          .first<{ n: number }>()
      )?.n,
    ).toBe(1);
  });
  it("replayed transactions cannot be reassigned to another checkout", async () => {
    await recordStripeCheckoutIntent(db, {
      checkoutSessionId: "cs_test_replay",
      userId: "stripe_user_two",
      kind: "credits",
      usdCents: 500,
      createdAt: now.getTime(),
    });
    await expect(
      fulfillVerifiedSandboxCheckout(
        db,
        { ...verified, sessionId: "cs_test_replay" },
        verified.accountId,
        now,
      ),
    ).rejects.toThrow("conflict");
  });
});
