import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { recordSandboxStripeEvent } from "@/worker/database/stripe-events";
import { recordSandboxSubscriptionOwnership } from "@/worker/database/stripe-subscription-ownership";
import { recordStripeCheckoutIntent } from "@/worker/database/stripe-checkout-intents";

const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");

describe("Stripe sandbox D1 event and checkout ownership", () => {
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
            name: "stripe-sandbox-local",
            modules: true,
            script: "export default { fetch() { return new Response('local'); } }",
            compatibilityDate: "2025-10-08",
            d1Databases: { DB: "stripe-sandbox-isolated" },
            outboundService: () => {
              throw new Error("Outbound network forbidden");
            },
          },
        ],
      }),
    );
    db = await mf.getD1Database("DB");
    await db.prepare("CREATE TABLE users (id TEXT PRIMARY KEY NOT NULL)").run();
    await db.prepare("INSERT INTO users(id) VALUES ('user_one'),('user_two')").run();
    for (const name of [
      "0047_stripe_sandbox_events.sql",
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
  });
  afterAll(async () => {
    await mf?.dispose();
  });

  it("records an event once and rejects changed evidence", async () => {
    const input = {
      eventId: "evt_123456",
      eventType: "checkout.session.completed",
      objectId: "cs_test_123456",
      digest: "a".repeat(64),
      createdAt: 1800000000000,
    };
    expect((await recordSandboxStripeEvent(db, input)).created).toBe(true);
    expect((await recordSandboxStripeEvent(db, input)).created).toBe(false);
    await expect(
      recordSandboxStripeEvent(db, { ...input, digest: "b".repeat(64) }),
    ).rejects.toThrow("conflict");
    expect(
      (
        await db
          .prepare("SELECT count(*) AS total FROM stripe_sandbox_events")
          .first<{ total: number }>()
      )?.total,
    ).toBe(1);
    await expect(
      db.prepare("DELETE FROM stripe_sandbox_events WHERE event_id=?").bind(input.eventId).run(),
    ).rejects.toThrow();
  });

  it("binds a checkout to one user and refuses reassignment", async () => {
    const input = {
      checkoutSessionId: "cs_test_123456",
      userId: "user_one",
      kind: "credits" as const,
      usdCents: 500,
      createdAt: 1800000000000,
    };
    expect((await recordStripeCheckoutIntent(db, input)).created).toBe(true);
    expect((await recordStripeCheckoutIntent(db, input)).created).toBe(false);
    await expect(recordStripeCheckoutIntent(db, { ...input, userId: "user_two" })).rejects.toThrow(
      "conflict",
    );
    await expect(recordStripeCheckoutIntent(db, { ...input, usdCents: 1000 })).rejects.toThrow(
      "conflict",
    );
    expect(
      (
        await db
          .prepare(
            "SELECT user_id AS userId FROM stripe_sandbox_checkout_intents WHERE session_id=?",
          )
          .bind(input.checkoutSessionId)
          .first<{ userId: string }>()
      )?.userId,
    ).toBe("user_one");
    await expect(
      db.prepare("UPDATE stripe_sandbox_checkout_intents SET user_id='user_two'").run(),
    ).rejects.toThrow();
  });
  it("binds subscription ownership only to the original checkout purchaser and plan", async () => {
    const stamp = 1800000000000;
    await recordStripeCheckoutIntent(db, {
      checkoutSessionId: "cs_test_monthly_1234",
      userId: "user_one",
      kind: "monthly",
      usdCents: 999,
      createdAt: stamp,
    });
    const input = {
      subscriptionId: "sub_monthly_1234",
      customerId: "cus_monthly_1234",
      checkoutSessionId: "cs_test_monthly_1234",
      userId: "user_one",
      plan: "monthly" as const,
      usdCents: 999,
      createdAt: stamp,
    };
    expect(await recordSandboxSubscriptionOwnership(db, input)).toEqual({ created: true });
    expect(await recordSandboxSubscriptionOwnership(db, input)).toEqual({ created: false });
    await expect(
      recordSandboxSubscriptionOwnership(db, { ...input, userId: "user_two" }),
    ).rejects.toThrow("ownership mismatch");
    await expect(
      recordSandboxSubscriptionOwnership(db, { ...input, customerId: "cus_other_1234" }),
    ).rejects.toThrow("conflict");
    await expect(
      recordSandboxSubscriptionOwnership(db, { ...input, subscriptionId: "sub_other_1234" }),
    ).rejects.toThrow();
    await expect(
      db.prepare("UPDATE stripe_sandbox_subscription_ownership SET user_id='user_two'").run(),
    ).rejects.toThrow();
    await expect(
      db.prepare("DELETE FROM stripe_sandbox_subscription_ownership").run(),
    ).rejects.toThrow();
  });
  it("rejects subscription ownership with an absent or mismatched Checkout intent", async () => {
    const stamp = 1800000000000;
    await recordStripeCheckoutIntent(db, {
      checkoutSessionId: "cs_test_annual_1234",
      userId: "user_two",
      kind: "annual",
      usdCents: 9999,
      createdAt: stamp,
    });
    const input = {
      subscriptionId: "sub_annual_1234",
      customerId: "cus_annual_1234",
      checkoutSessionId: "cs_test_annual_1234",
      userId: "user_one",
      plan: "annual" as const,
      usdCents: 9999,
      createdAt: stamp,
    };
    await expect(recordSandboxSubscriptionOwnership(db, input)).rejects.toThrow();
    await expect(
      recordSandboxSubscriptionOwnership(db, {
        ...input,
        userId: "user_two",
        checkoutSessionId: "cs_test_unknown_1234",
      }),
    ).rejects.toThrow();
    expect(await recordSandboxSubscriptionOwnership(db, { ...input, userId: "user_two" })).toEqual({
      created: true,
    });
  });
});
