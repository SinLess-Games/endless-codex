import {
  listExpiredSandboxInvoiceReviews,
  recordExpiredSandboxInvoiceReview,
  resolveRefundedSandboxInvoiceReview,
} from "@/worker/database/stripe-expired-invoice-review";
import { recordStripeCheckoutIntent } from "@/worker/database/stripe-checkout-intents";
import { recordSandboxSubscriptionOwnership } from "@/worker/database/stripe-subscription-ownership";
import {
  submitBillingAdjustmentRequest,
  reviewBillingAdjustmentRequest,
} from "@/worker/database/billing-approval-requests";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyBillingAdjustment } from "@/worker/database/billing-adjustments";
import { changeBillingRestriction } from "@/worker/database/billing-restrictions";
import { hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import { reverseBillingPurchase } from "@/worker/database/billing-reversals";
import { fulfillBillingPurchase } from "@/worker/database/billing-purchases";
import { recoverBillingSubscription } from "@/worker/database/billing-recovery";
import { refreshBillingGrants } from "@/worker/database/billing-grants";
import { settleBillingReservation } from "@/worker/database/billing-settlements";
import { createBillingReservationStore } from "@/worker/database/billing-reservations";

const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const now = new Date("2026-12-04T12:00:00Z");

describe("billing reservation atomicity in local D1", () => {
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
            name: "billing-local",
            modules: true,
            script: "export default { fetch() { return new Response('local'); } }",
            compatibilityDate: "2025-10-08",
            d1Databases: { DB: "billing-isolated" },
            outboundService: () => {
              throw new Error("Outbound network forbidden");
            },
          },
        ],
      }),
    );
    db = await mf.getD1Database("DB");
    const base = readFileSync(
      new URL("../../../migrations/0001_foundation.sql", import.meta.url),
      "utf8",
    );
    await db.batch(
      base
        .replace(/^--.*$/gm, "")
        .split(";")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s)),
    );
    const migration = readFileSync(
      new URL("../../../migrations/0039_billing_wallet_foundation.sql", import.meta.url),
      "utf8",
    );
    await db.batch(
      migration
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s)),
    );
    const next = readFileSync(
      new URL("../../../migrations/0040_billing_grants_settlement.sql", import.meta.url),
      "utf8",
    );
    await db.batch(
      next
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s)),
    );
    const recovery = readFileSync(
      new URL("../../../migrations/0041_billing_recovery.sql", import.meta.url),
      "utf8",
    );
    await db.batch(
      recovery
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s)),
    );
    const purchases = readFileSync(
      new URL("../../../migrations/0042_billing_purchases.sql", import.meta.url),
      "utf8",
    );
    await db.batch(
      purchases
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s)),
    );
    const reversals = readFileSync(
      new URL("../../../migrations/0043_billing_purchase_reversals.sql", import.meta.url),
      "utf8",
    );
    await db.batch(
      reversals
        .split("--> statement-breakpoint")
        .map((s) => s.trim())
        .filter(Boolean)
        .map((s) => db.prepare(s)),
    );
    for (const name of [
      "0002_feature_flags.sql",
      "0003_auth_foundation.sql",
      "0006_auth_totp.sql",
      "0016_authorization_roles.sql",
      "0044_billing_restrictions.sql",
      "0045_omniscient_dreaming_celestial.sql",
    ]) {
      const sql = readFileSync(new URL("../../../migrations/" + name, import.meta.url), "utf8");
      await db.batch(
        sql
          .split("--> statement-breakpoint")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => db.prepare(s)),
      );
    }
    const approvalMigration = readFileSync(
      new URL("../../../migrations/0046_billing_adjustment_approvals.sql", import.meta.url),
      "utf8",
    );
    await db.batch(
      approvalMigration
        .split("--> statement-breakpoint")
        .map((statement) => statement.trim())
        .filter(Boolean)
        .map((statement) => db.prepare(statement)),
    );
    await db.prepare("ALTER TABLE auth_web_sessions ADD mfa_verified_factor_id text").run();
    for (const name of [
      "0047_stripe_sandbox_events.sql",
      "0048_stripe_sandbox_checkout_intents.sql",
      "0049_stripe_sandbox_subscription_ownership.sql",
      "0050_stripe_sandbox_invoice_transitions.sql",
      "0051_stripe_sandbox_late_invoice_reactivations.sql",
      "0052_stripe_sandbox_expired_invoice_reviews.sql",
      "0053_stripe_sandbox_expired_invoice_resolutions.sql",
    ]) {
      const sql = readFileSync(new URL("../../../migrations/" + name, import.meta.url), "utf8");
      await db.batch(
        sql
          .split("--> statement-breakpoint")
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => db.prepare(s)),
      );
    }
  });
  afterAll(async () => {
    await mf?.dispose();
  });

  async function wallet(
    id: string,
    daily = 10,
    accumulated = 20,
    purchased = 170,
    restricted = 0,
    period = "2026-12-04",
  ) {
    await db.batch([
      db.prepare("INSERT INTO users(id,display_name) VALUES (?,?)").bind(id, id),
      db
        .prepare(
          "INSERT INTO billing_wallets(user_id,daily,accumulated,purchased,daily_period,restricted) VALUES (?,?,?,?,?,?)",
        )
        .bind(id, daily, accumulated, purchased, period, restricted),
    ]);
  }
  const read = (id: string) =>
    db
      .prepare("SELECT daily,accumulated,purchased FROM billing_wallets WHERE user_id=?")
      .bind(id)
      .first();

  it("debits once in priority order, including idempotent retry", async () => {
    await wallet("one");
    const store = createBillingReservationStore(db);
    const request = { userId: "one", operationId: "request-1", amount: 40, now };
    expect(await store.reserve(request)).toMatchObject({
      created: true,
      dailyDelta: -10,
      accumulatedDelta: -20,
      purchasedDelta: -10,
    });
    expect(await store.reserve(request)).toMatchObject({ created: false, amount: 40 });
    expect(await read("one")).toEqual({ daily: 0, accumulated: 0, purchased: 160 });
    await expect(store.reserve({ ...request, amount: 39 })).rejects.toThrow("idempotency conflict");
    await expect(
      db.prepare("DELETE FROM billing_ledger WHERE user_id=?").bind("one").run(),
    ).rejects.toThrow();
  });

  it("rejects stale, restricted, over-cap and unknown wallets", async () => {
    await wallet("stale", 10, 20, 170, 0, "2026-12-03");
    await wallet("restricted", 10, 20, 170, 1);
    await wallet("over");
    const store = createBillingReservationStore(db);
    for (const userId of ["stale", "restricted", "missing"]) {
      expect(await store.reserve({ userId, operationId: "same", amount: 1, now })).toBeNull();
    }
    expect(
      await store.reserve({ userId: "over", operationId: "same", amount: 41, now }),
    ).toBeNull();
    expect(await read("over")).toEqual({ daily: 10, accumulated: 20, purchased: 170 });
  });

  it("serializes competing reservations against the current balance", async () => {
    await wallet("race", 200, 0, 0);
    const store = createBillingReservationStore(db);
    const results = await Promise.all(
      ["a", "b"].map((operationId) =>
        store.reserve({ userId: "race", operationId, amount: 40, now }),
      ),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await read("race")).toEqual({ daily: 160, accumulated: 0, purchased: 0 });
  });
  it("settles once and restores unused credits in reverse spending order", async () => {
    await wallet("settle");
    const store = createBillingReservationStore(db);
    await store.reserve({ userId: "settle", operationId: "s", amount: 40, now });
    const input = { userId: "settle", operationId: "s", actual: 15, now };
    expect(await settleBillingReservation(db, input)).toEqual({ actual: 15, created: true });
    expect(await read("settle")).toEqual({ daily: 0, accumulated: 15, purchased: 170 });
    expect(await settleBillingReservation(db, input)).toEqual({ actual: 15, created: false });
    await expect(settleBillingReservation(db, { ...input, actual: 14 })).rejects.toThrow(
      "idempotency conflict",
    );
  });

  it("refreshes daily allowances and grants monthly premium shards only once", async () => {
    await db.prepare("INSERT INTO users(id,display_name) VALUES ('grant','grant')").run();
    await db
      .prepare(
        "INSERT INTO billing_entitlements(user_id,plan,paid_until) VALUES ('grant','monthly',?)",
      )
      .bind(now.getTime() + 86400000 * 30)
      .run();
    await Promise.all([
      refreshBillingGrants(db, "grant", now),
      refreshBillingGrants(db, "grant", now),
    ]);
    expect(await read("grant")).toEqual({ daily: 200, accumulated: 300, purchased: 0 });
    expect(
      await db.prepare("SELECT shards FROM billing_wallets WHERE user_id='grant'").first(),
    ).toEqual({ shards: 100 });
    const next = new Date(now.getTime() + 86400000);
    await refreshBillingGrants(db, "grant", next);
    expect(await read("grant")).toEqual({ daily: 200, accumulated: 600, purchased: 0 });
    expect(
      await db.prepare("SELECT shards FROM billing_wallets WHERE user_id='grant'").first(),
    ).toEqual({ shards: 100 });
  });

  it("does not restore expired daily credits after midnight", async () => {
    await wallet("midnight", 200, 0, 0);
    await createBillingReservationStore(db).reserve({
      userId: "midnight",
      operationId: "s",
      amount: 40,
      now,
    });
    const next = new Date(now.getTime() + 86400000);
    await refreshBillingGrants(db, "midnight", next);
    await settleBillingReservation(db, {
      userId: "midnight",
      operationId: "s",
      actual: 0,
      now: next,
    });
    expect(await read("midnight")).toEqual({ daily: 200, accumulated: 0, purchased: 0 });
  });
  it("recovers missed grants and renews atomically without duplicate awards", async () => {
    const end = Date.parse("2026-11-30T12:00:00Z");
    const recovered = Date.parse("2026-12-02T12:00:00Z");
    await wallet("recover", 200, 0, 0, 0, "2026-12-02");
    await db
      .prepare(
        "INSERT INTO billing_entitlements(user_id,plan,paid_until,grace_until,updated_at) VALUES ('recover','annual',?,?,?)",
      )
      .bind(end, end + 604800000, end)
      .run();
    const input = {
      eventId: "evt-recover",
      userId: "recover",
      previousPaidUntil: end,
      recoveredAt: recovered,
      newPaidUntil: recovered + 30 * 86400000,
    };
    expect(await recoverBillingSubscription(db, input)).toEqual({ created: true });
    expect(await recoverBillingSubscription(db, input)).toEqual({ created: false });
    expect(await read("recover")).toEqual({ daily: 200, accumulated: 600, purchased: 0 });
    expect(
      await db.prepare("SELECT shards FROM billing_wallets WHERE user_id='recover'").first(),
    ).toEqual({ shards: 100 });
    expect(
      await db
        .prepare(
          "SELECT plan,paid_until,grace_until FROM billing_entitlements WHERE user_id='recover'",
        )
        .first(),
    ).toEqual({ plan: "annual", paid_until: input.newPaidUntil, grace_until: null });
    await expect(recoverBillingSubscription(db, { ...input, eventId: "other" })).rejects.toThrow();
    await expect(
      recoverBillingSubscription(db, { ...input, newPaidUntil: input.newPaidUntil + 1 }),
    ).rejects.toThrow("idempotency conflict");
  });
  it("serializes simultaneous subscription recovery events without duplicate grants", async () => {
    const end = Date.parse("2026-11-30T12:00:00Z");
    const recoveredAt = Date.parse("2026-12-02T12:00:00Z");
    await wallet("recover-parallel", 200, 0, 0, 0, "2026-12-02");
    await db
      .prepare(
        "INSERT INTO billing_entitlements(user_id,plan,paid_until,grace_until,updated_at) VALUES ('recover-parallel','monthly',?,?,?)",
      )
      .bind(end, end + 604800000, end)
      .run();
    const input = {
      eventId: "evt-recover-parallel",
      userId: "recover-parallel",
      previousPaidUntil: end,
      recoveredAt,
      newPaidUntil: recoveredAt + 30 * 86400000,
    };
    const results = await Promise.all(
      Array.from({ length: 8 }, () => recoverBillingSubscription(db, input)),
    );
    expect(results.filter((result) => result.created)).toHaveLength(1);
    expect(await read("recover-parallel")).toEqual({ daily: 200, accumulated: 600, purchased: 0 });
    expect(
      await db
        .prepare("SELECT shards FROM billing_wallets WHERE user_id='recover-parallel'")
        .first(),
    ).toEqual({ shards: 100 });
    expect(
      (
        await db
          .prepare("SELECT count(*) AS n FROM billing_recoveries WHERE user_id='recover-parallel'")
          .first<{ n: number }>()
      )?.n,
    ).toBe(1);
  });
  it("fulfills paid packs once and rejects mismatched transaction replay", async () => {
    await wallet("buyer", 200, 0, 0);
    const input = {
      transactionId: "pack1",
      userId: "buyer",
      kind: "credits" as const,
      usdCents: 500,
      now,
    };
    expect(await fulfillBillingPurchase(db, input)).toEqual({ created: true, units: 5000 });
    expect(await fulfillBillingPurchase(db, input)).toEqual({ created: false, units: 5000 });
    await expect(fulfillBillingPurchase(db, { ...input, usdCents: 1000 })).rejects.toThrow(
      "idempotency conflict",
    );
    expect(await read("buyer")).toEqual({ daily: 200, accumulated: 0, purchased: 5000 });
    await fulfillBillingPurchase(db, {
      ...input,
      transactionId: "pack2",
      kind: "shards",
      usdCents: 500,
    });
    expect(
      await db.prepare("SELECT shards FROM billing_wallets WHERE user_id='buyer'").first(),
    ).toEqual({ shards: 550 });
  });

  it("grants lifetime once and rejects unsupported recurring upgrades", async () => {
    await wallet("lifetime", 200, 0, 0);
    const input = {
      transactionId: "life1",
      userId: "lifetime",
      kind: "lifetime" as const,
      usdCents: 39999,
      now,
    };
    expect(await fulfillBillingPurchase(db, input)).toEqual({ created: true, units: 100000 });
    expect(await fulfillBillingPurchase(db, input)).toEqual({ created: false, units: 100000 });
    await expect(
      fulfillBillingPurchase(db, { ...input, transactionId: "life2" }),
    ).rejects.toThrow();
    expect(await read("lifetime")).toEqual({ daily: 200, accumulated: 100000, purchased: 0 });
    await wallet("recurring", 200, 0, 0);
    await db
      .prepare(
        "INSERT INTO billing_entitlements(user_id,plan,paid_until) VALUES ('recurring','monthly',?)",
      )
      .bind(now.getTime() + 86400000)
      .run();
    await expect(
      fulfillBillingPurchase(db, { ...input, userId: "recurring", transactionId: "life3" }),
    ).rejects.toThrow();
    expect(await read("recurring")).toEqual({ daily: 200, accumulated: 0, purchased: 0 });
  });
  it("reverses a spent credit pack once, preserving unrelated balances", async () => {
    await wallet("refund", 200, 300, 0);
    const input = {
      transactionId: "refund-pack",
      userId: "refund",
      kind: "credits" as const,
      usdCents: 500,
      now,
    };
    await fulfillBillingPurchase(db, input);
    await createBillingReservationStore(db).reserve({
      userId: "refund",
      operationId: "spent",
      amount: 1000,
      now,
    });
    await settleBillingReservation(db, {
      userId: "refund",
      operationId: "spent",
      actual: 1000,
      now,
    });
    await refreshBillingGrants(db, "refund", new Date(now.getTime() + 86400000));
    const reversal = {
      transactionId: input.transactionId,
      userId: "refund",
      reversalId: "reverse1",
      reason: "refund" as const,
      usdCents: 500,
      now,
    };
    expect(await reverseBillingPurchase(db, reversal)).toEqual({ created: true });
    expect(await reverseBillingPurchase(db, reversal)).toEqual({ created: false });
    expect(await read("refund")).toEqual({ daily: 200, accumulated: 0, purchased: -500 });
    await expect(
      reverseBillingPurchase(db, { ...reversal, reversalId: "reverse2" }),
    ).rejects.toThrow("already reversed");
    expect(
      await createBillingReservationStore(db).reserve({
        userId: "refund",
        operationId: "deficit",
        amount: 41,
        now: new Date(now.getTime() + 86400000),
      }),
    ).toBeNull();
    await fulfillBillingPurchase(db, { ...input, transactionId: "refund-new" });
    expect(await read("refund")).toEqual({ daily: 200, accumulated: 0, purchased: 4500 });
  });

  it("rejects partial or cross-account reversals and preserves AI credits on shard chargeback", async () => {
    await wallet("shard-reverse", 200, 300, 400);
    await fulfillBillingPurchase(db, {
      transactionId: "shard-purchase",
      userId: "shard-reverse",
      kind: "shards",
      usdCents: 500,
      now,
    });
    const input = {
      transactionId: "shard-purchase",
      userId: "shard-reverse",
      reversalId: "shard-reversal",
      reason: "chargeback" as const,
      usdCents: 500,
      now,
    };
    await expect(reverseBillingPurchase(db, { ...input, usdCents: 100 })).rejects.toThrow();
    await expect(reverseBillingPurchase(db, { ...input, userId: "other" })).rejects.toThrow();
    expect(await reverseBillingPurchase(db, input)).toEqual({ created: true });
    expect(await read("shard-reverse")).toEqual({ daily: 200, accumulated: 300, purchased: 400 });
    expect(
      await db.prepare("SELECT shards FROM billing_wallets WHERE user_id='shard-reverse'").first(),
    ).toEqual({ shards: 0 });
  });
  it("requires current finance authority, fresh MFA and release flags to change restrictions", async () => {
    await wallet("restriction-target", 200, 300, 400);
    const at = now.getTime();
    const token = "a".repeat(64);
    const actor = "restriction-finance";
    await db.batch([
      db.prepare("INSERT INTO users(id,display_name) VALUES (?,?)").bind(actor, actor),
      db
        .prepare("INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES (?,?,?)")
        .bind(actor, "finance@example.test", at - 10000),
      db
        .prepare(
          "INSERT INTO staff_role_assignments(user_id,role,granted_at) VALUES (?,'finance',?)",
        )
        .bind(actor, at - 2000),
      db
        .prepare(
          "INSERT INTO auth_totp_factors(user_id,factor_id,sealed_seed,key_version,created_at,enrollment_expires_at,confirmed_at,last_accepted_step) VALUES (?,'finance-factor',?,1,?,?,?,2)",
        )
        .bind(actor, "a".repeat(96), at - 9000, at + 2000, at - 5000),
      db
        .prepare(
          "INSERT INTO auth_web_sessions(id,token_hash,user_id,created_at,expires_at,mfa_verified_factor_id) VALUES ('finance-session',?,?,?,?,'finance-factor')",
        )
        .bind(await hashOpaqueAuthToken(token), actor, at - 1000, at + 60000),
    ]);
    const input = {
      userId: "restriction-target",
      restricted: true,
      reason: "Verified anomaly review",
    };
    expect(await changeBillingRestriction(db, token, input, now)).toBeNull();
    for (const key of ["adminConsole", "adminBilling"])
      await db
        .prepare(
          "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) VALUES (?,1,1,?,'test')",
        )
        .bind(key, actor)
        .run();
    expect(await changeBillingRestriction(db, token, input, now)).toHaveProperty("id");
    expect(await changeBillingRestriction(db, token, input, now)).toBeNull();
    expect(
      await createBillingReservationStore(db).reserve({
        userId: input.userId,
        operationId: "blocked",
        amount: 1,
        now,
      }),
    ).toBeNull();
    await db
      .prepare("UPDATE staff_role_assignments SET revoked_at=? WHERE user_id=?")
      .bind(at, actor)
      .run();
    expect(
      await changeBillingRestriction(db, token, { ...input, restricted: false }, now),
    ).toBeNull();
    expect(await read(input.userId)).toEqual({ daily: 200, accumulated: 300, purchased: 400 });
    expect(
      await db
        .prepare("SELECT count(*) AS count FROM billing_restriction_audit WHERE user_id=?")
        .bind(input.userId)
        .first(),
    ).toEqual({ count: 1 });
  });
  it("applies financial adjustments atomically under concurrent cap pressure", async () => {
    await wallet("adjust-target", 0, 0, 0);
    await db
      .prepare(
        "INSERT INTO users(id,display_name) VALUES ('adjust-admin','adjust-admin'),('adjust-approver','adjust-approver')",
      )
      .run();
    const at = now.getTime();
    const insert = (id: string, amount: number, approver: string | null = null) =>
      db
        .prepare(
          "INSERT INTO billing_adjustments(id,user_id,actor_id,approver_id,currency,amount,reason,status,created_at,applied_at) VALUES (?,'adjust-target','adjust-admin',?,'aiCredits',?,'Documented correction','applied',?,?)",
        )
        .bind(id, approver, amount, at, at)
        .run();
    const attempts = await Promise.allSettled([
      insert("adjust-one", 5000),
      insert("adjust-two", 5000),
      insert("adjust-three", 1),
    ]);
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(2);
    expect(attempts.filter((a) => a.status === "rejected")).toHaveLength(1);
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id='adjust-target'")
        .first(),
    ).toEqual({ purchased: 10000 });
    await expect(insert("adjust-four", 1, "adjust-approver")).resolves.toBeDefined();
    await expect(insert("adjust-four", 1, "adjust-approver")).rejects.toThrow();
    await expect(
      db.prepare("DELETE FROM billing_adjustments WHERE id='adjust-one'").run(),
    ).rejects.toThrow();
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id='adjust-target'")
        .first(),
    ).toEqual({ purchased: 10001 });
  });
  it("rejects unauthenticated financial adjustments without mutating wallets", async () => {
    await wallet("approval-negative", 0, 0, 0);
    const input = {
      id: "invalid-approval",
      userId: "approval-negative",
      currency: "aiCredits",
      amount: 5001,
      reason: "Correction",
    };
    expect(await applyBillingAdjustment(db, "invalid", null, input, now)).toBeNull();
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id='approval-negative'")
        .first(),
    ).toEqual({ purchased: 0 });
  });
  it("rejects invalid adjustment approval inputs without changing wallet", async () => {
    await wallet("approval-validation", 0, 0, 0);
    const input = {
      id: "approval-validation-1",
      userId: "approval-validation",
      currency: "aiCredits",
      amount: 5001,
      reason: "Documented correction",
    };
    expect(await applyBillingAdjustment(db, "invalid", null, input, now)).toBeNull();
    expect(
      await applyBillingAdjustment(db, "invalid", null, { ...input, amount: 0 }, now),
    ).toBeNull();
    expect(
      await applyBillingAdjustment(db, "invalid", null, { ...input, reason: "" }, now),
    ).toBeNull();
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id='approval-validation'")
        .first(),
    ).toEqual({ purchased: 0 });
  });
  it("requires distinct authorized administrators and rejects revoked approval sessions", async () => {
    await wallet("approval-live-target", 0, 0, 0);
    const at = now.getTime();
    const members = [
      { id: "approval-live-finance", token: "c".repeat(64), factor: "approval-live-factor-1" },
      { id: "approval-live-owner", token: "d".repeat(64), factor: "approval-live-factor-2" },
    ];
    for (const [index, member] of members.entries()) {
      await db.batch([
        db.prepare("INSERT INTO users(id,display_name) VALUES (?,?)").bind(member.id, member.id),
        db
          .prepare("INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES (?,?,?)")
          .bind(member.id, member.id + "@example.test", at - 10000),
        db
          .prepare("INSERT INTO staff_role_assignments(user_id,role,granted_at) VALUES (?,?,?)")
          .bind(member.id, index ? "owner" : "finance", at - 2000),
        db
          .prepare(
            "INSERT INTO auth_totp_factors(user_id,factor_id,sealed_seed,key_version,created_at,enrollment_expires_at,confirmed_at,last_accepted_step) VALUES (?,?,?,1,?,?,?,2)",
          )
          .bind(member.id, member.factor, "a".repeat(96), at - 9000, at + 2000, at - 5000),
        db
          .prepare(
            "INSERT INTO auth_web_sessions(id,token_hash,user_id,created_at,expires_at,mfa_verified_factor_id) VALUES (?,?,?,?,?,?)",
          )
          .bind(
            "approval-live-session-" + index,
            await hashOpaqueAuthToken(member.token),
            member.id,
            at - 1000,
            at + 60000,
            member.factor,
          ),
      ]);
    }
    const input = {
      id: "approval-live-first",
      userId: "approval-live-target",
      currency: "aiCredits",
      amount: 5001,
      reason: "Documented correction",
    };
    expect(
      await applyBillingAdjustment(db, members[0]!.token, members[0]!.token, input, now),
    ).toBeNull();
    expect(
      await applyBillingAdjustment(db, members[0]!.token, members[1]!.token, input, now),
    ).toHaveProperty("id", input.id);
    const pending = { ...input, id: "approval-request-separated", amount: 7000 };
    expect(
      await submitBillingAdjustmentRequest(db, members[0]!.token, pending, now),
    ).toHaveProperty("id", pending.id);
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id='approval-live-target'")
        .first(),
    ).toEqual({ purchased: 5001 });
    expect(
      await reviewBillingAdjustmentRequest(
        db,
        members[0]!.token,
        { id: pending.id, decision: "approved" },
        now,
      ),
    ).toBeNull();
    expect(
      await reviewBillingAdjustmentRequest(
        db,
        members[1]!.token,
        { id: pending.id, decision: "approved" },
        now,
      ),
    ).toHaveProperty("status", "approved");
    expect(
      await reviewBillingAdjustmentRequest(
        db,
        members[1]!.token,
        { id: pending.id, decision: "approved" },
        now,
      ),
    ).toBeNull();
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id='approval-live-target'")
        .first(),
    ).toEqual({ purchased: 12001 });
    const raced = { ...input, id: "approval-request-raced", amount: 7000 };
    expect(await submitBillingAdjustmentRequest(db, members[0]!.token, raced, now)).toHaveProperty(
      "id",
      raced.id,
    );
    const competing = await Promise.allSettled(
      Array.from({ length: 4 }, () =>
        reviewBillingAdjustmentRequest(
          db,
          members[1]!.token,
          { id: raced.id, decision: "approved" },
          now,
        ),
      ),
    );
    expect(
      competing.filter((r) => r.status === "fulfilled" && r.value?.status === "approved"),
    ).toHaveLength(1);
    expect(competing.filter((r) => r.status === "rejected")).toHaveLength(0);
    expect(
      await db
        .prepare("SELECT count(*) AS count FROM billing_adjustments WHERE id=?")
        .bind(raced.id)
        .first(),
    ).toEqual({ count: 1 });
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id='approval-live-target'")
        .first(),
    ).toEqual({ purchased: 19001 });
    const rejected = { ...input, id: "approval-request-rejected", amount: 7000 };
    expect(
      await submitBillingAdjustmentRequest(db, members[0]!.token, rejected, now),
    ).toHaveProperty("id", rejected.id);
    expect(
      await reviewBillingAdjustmentRequest(
        db,
        members[1]!.token,
        { id: rejected.id, decision: "rejected" },
        now,
      ),
    ).toHaveProperty("status", "rejected");
    expect(
      await reviewBillingAdjustmentRequest(
        db,
        members[1]!.token,
        { id: rejected.id, decision: "approved" },
        now,
      ),
    ).toBeNull();
    const expired = { ...input, id: "approval-request-expired", amount: 7000 };
    expect(
      await submitBillingAdjustmentRequest(db, members[0]!.token, expired, now),
    ).toHaveProperty("id", expired.id);
    const future = new Date(at + 86400000);
    expect(
      await reviewBillingAdjustmentRequest(
        db,
        members[1]!.token,
        { id: expired.id, decision: "approved" },
        future,
      ),
    ).toBeNull();
    expect(
      await db
        .prepare("SELECT status FROM billing_adjustment_requests WHERE id=?")
        .bind(expired.id)
        .first(),
    ).toEqual({ status: "pending" });
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id='approval-live-target'")
        .first(),
    ).toEqual({ purchased: 19001 });
    const revokedDuringReview = { ...input, id: "approval-request-role-revoked", amount: 7000 };
    expect(
      await submitBillingAdjustmentRequest(db, members[0]!.token, revokedDuringReview, now),
    ).toHaveProperty("id", revokedDuringReview.id);
    await db
      .prepare("UPDATE staff_role_assignments SET revoked_at=? WHERE user_id=?")
      .bind(at - 1, members[1]!.id)
      .run();
    expect(
      await reviewBillingAdjustmentRequest(
        db,
        members[1]!.token,
        { id: revokedDuringReview.id, decision: "approved" },
        now,
      ),
    ).toBeNull();
    expect(
      await db
        .prepare("SELECT status FROM billing_adjustment_requests WHERE id=?")
        .bind(revokedDuringReview.id)
        .first(),
    ).toEqual({ status: "pending" });
    expect(
      await db
        .prepare("SELECT count(*) AS count FROM billing_adjustments WHERE id=?")
        .bind(revokedDuringReview.id)
        .first(),
    ).toEqual({ count: 0 });
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id='approval-live-target'")
        .first(),
    ).toEqual({ purchased: 19001 });
    await db
      .prepare("UPDATE staff_role_assignments SET revoked_at=NULL WHERE user_id=?")
      .bind(members[1]!.id)
      .run();
    const revokedRequester = { ...input, id: "approval-request-requester-revoked", amount: 7000 };
    expect(
      await submitBillingAdjustmentRequest(db, members[0]!.token, revokedRequester, now),
    ).toHaveProperty("id", revokedRequester.id);
    await db
      .prepare("UPDATE staff_role_assignments SET revoked_at=? WHERE user_id=?")
      .bind(at - 1, members[0]!.id)
      .run();
    expect(
      await reviewBillingAdjustmentRequest(
        db,
        members[1]!.token,
        { id: revokedRequester.id, decision: "approved" },
        now,
      ),
    ).toBeNull();
    expect(
      await db
        .prepare("SELECT status FROM billing_adjustment_requests WHERE id=?")
        .bind(revokedRequester.id)
        .first(),
    ).toEqual({ status: "pending" });
    expect(
      await db
        .prepare("SELECT count(*) AS count FROM billing_adjustments WHERE id=?")
        .bind(revokedRequester.id)
        .first(),
    ).toEqual({ count: 0 });
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id='approval-live-target'")
        .first(),
    ).toEqual({ purchased: 19001 });
    await db
      .prepare("UPDATE staff_role_assignments SET revoked_at=NULL WHERE user_id=?")
      .bind(members[0]!.id)
      .run();
    const restrictedDuringReview = { ...input, id: "approval-request-restricted", amount: 7000 };
    expect(
      await submitBillingAdjustmentRequest(db, members[0]!.token, restrictedDuringReview, now),
    ).toHaveProperty("id", restrictedDuringReview.id);
    await db
      .prepare("UPDATE billing_wallets SET restricted=1 WHERE user_id=?")
      .bind(input.userId)
      .run();
    await expect(
      reviewBillingAdjustmentRequest(
        db,
        members[1]!.token,
        { id: restrictedDuringReview.id, decision: "approved" },
        now,
      ),
    ).rejects.toThrow();
    expect(
      await db
        .prepare("SELECT status FROM billing_adjustment_requests WHERE id=?")
        .bind(restrictedDuringReview.id)
        .first(),
    ).toEqual({ status: "pending" });
    expect(
      await db
        .prepare("SELECT count(*) AS count FROM billing_adjustments WHERE id=?")
        .bind(restrictedDuringReview.id)
        .first(),
    ).toEqual({ count: 0 });
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id=?")
        .bind(input.userId)
        .first(),
    ).toEqual({ purchased: 19001 });
    await db
      .prepare("UPDATE billing_wallets SET restricted=0 WHERE user_id=?")
      .bind(input.userId)
      .run();
    expect(
      await submitBillingAdjustmentRequest(
        db,
        members[0]!.token,
        { ...input, id: "approval-invalid-amount", amount: Number.MAX_SAFE_INTEGER + 1 },
        now,
      ),
    ).toBeNull();
    expect(
      await submitBillingAdjustmentRequest(
        db,
        members[0]!.token,
        { ...input, id: "approval-invalid-reason", reason: " " },
        now,
      ),
    ).toBeNull();
    expect(
      await reviewBillingAdjustmentRequest(
        db,
        members[1]!.token,
        { id: restrictedDuringReview.id, decision: "invalid" },
        now,
      ),
    ).toBeNull();
    // Keep the approver session unexpired and otherwise eligible, but make its MFA older than five minutes.
    await db.batch([
      db
        .prepare(
          "UPDATE auth_identities SET email_verified_at=? WHERE user_id='approval-live-owner'",
        )
        .bind(at - 500000),
      db
        .prepare(
          "UPDATE staff_role_assignments SET granted_at=? WHERE user_id='approval-live-owner'",
        )
        .bind(at - 400000),
      db
        .prepare(
          "UPDATE auth_totp_factors SET created_at=?,confirmed_at=? WHERE user_id='approval-live-owner'",
        )
        .bind(at - 470000, at - 450000),
      db
        .prepare("UPDATE auth_web_sessions SET created_at=? WHERE id='approval-live-session-1'")
        .bind(at - 301000),
    ]);
    expect(
      await applyBillingAdjustment(
        db,
        members[0]!.token,
        members[1]!.token,
        { ...input, id: "approval-expired-mfa" },
        now,
      ),
    ).toBeNull();
    // Restore fresh MFA while revoking the approver's staff authority.
    await db.batch([
      db
        .prepare("UPDATE auth_web_sessions SET created_at=? WHERE id='approval-live-session-1'")
        .bind(at - 1000),
      db
        .prepare(
          "UPDATE staff_role_assignments SET granted_at=?,revoked_at=? WHERE user_id='approval-live-owner'",
        )
        .bind(at - 2000, at - 100),
    ]);
    expect(
      await applyBillingAdjustment(
        db,
        members[0]!.token,
        members[1]!.token,
        { ...input, id: "approval-revoked-role" },
        now,
      ),
    ).toBeNull();
    await db
      .prepare("UPDATE auth_web_sessions SET revoked_at=? WHERE id='approval-live-session-1'")
      .bind(at)
      .run();
    expect(
      await applyBillingAdjustment(
        db,
        members[0]!.token,
        members[1]!.token,
        { ...input, id: "approval-live-second" },
        now,
      ),
    ).toBeNull();
    expect(
      await db
        .prepare("SELECT purchased FROM billing_wallets WHERE user_id='approval-live-target'")
        .first(),
    ).toEqual({ purchased: 19001 });
  });
  it("restricts the paginated sandbox invoice inbox to fresh authorized finance sessions", async () => {
    const at = now.getTime();
    const actor = "inbox-finance";
    const token = "b".repeat(64);
    const playerToken = "7".repeat(64);
    await db.batch([
      db.prepare("INSERT INTO users(id,display_name) VALUES (?,?)").bind(actor, actor),
      db.prepare(
        "INSERT INTO users(id,display_name) VALUES ('inbox-customer','Synthetic customer')",
      ),
      db
        .prepare("INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES (?,?,?)")
        .bind(actor, "inbox-finance@example.test", at - 1000000),
      db
        .prepare("INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES (?,?,?)")
        .bind("inbox-customer", "inbox-customer@example.test", at - 1000000),
      db
        .prepare(
          "INSERT INTO staff_role_assignments(user_id,role,granted_at) VALUES (?,'finance',?)",
        )
        .bind(actor, at - 900000),
      db
        .prepare(
          "INSERT INTO auth_totp_factors(user_id,factor_id,sealed_seed,key_version,created_at,enrollment_expires_at,confirmed_at,last_accepted_step) VALUES (?,'inbox-factor',?,1,?,?,?,2)",
        )
        .bind(actor, "a".repeat(96), at - 950000, at - 650000, at - 925000),
      db
        .prepare(
          "INSERT INTO auth_web_sessions(id,token_hash,user_id,created_at,expires_at,mfa_verified_factor_id) VALUES ('inbox-staff-session',?,?,?,?,'inbox-factor')",
        )
        .bind(await hashOpaqueAuthToken(token), actor, at - 1000, at + 60000),
      db
        .prepare(
          "INSERT INTO auth_web_sessions(id,token_hash,user_id,created_at,expires_at) VALUES ('inbox-player-session',?,?,?,?)",
        )
        .bind(await hashOpaqueAuthToken(playerToken), "inbox-customer", at - 1000, at + 60000),
    ]);
    async function flags(enabled: number) {
      for (const key of ["adminConsole", "adminBilling"])
        await db
          .prepare(
            "INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason) SELECT ?,coalesce(max(revision),0)+1,?,?,'inbox fixture' FROM feature_flag_changes WHERE key=?",
          )
          .bind(key, enabled, actor, key)
          .run();
    }
    await flags(0);
    expect(await listExpiredSandboxInvoiceReviews(db, token, {}, now)).toBeNull();
    await flags(1);
    expect(await listExpiredSandboxInvoiceReviews(db, token, {}, now)).toEqual({
      items: [],
      nextCursor: null,
    });
    for (const [index, userId] of ["inbox-customer", actor, "inbox-customer"].entries()) {
      const checkoutSessionId = "cs_test_inbox_" + index;
      const subscriptionId = "sub_inbox_" + index;
      await recordStripeCheckoutIntent(db, {
        checkoutSessionId,
        userId,
        kind: "monthly",
        usdCents: 999,
        createdAt: at - 100000,
      });
      await recordSandboxSubscriptionOwnership(db, {
        subscriptionId,
        customerId: "cus_inbox_" + index,
        checkoutSessionId,
        userId,
        plan: "monthly",
        usdCents: 999,
        createdAt: at - 100000,
      });
      expect(
        await recordExpiredSandboxInvoiceReview(
          db,
          {
            invoiceId: "in_inbox_" + index,
            subscriptionId,
            userId,
            accountId: "acct_synthetic",
            paymentIntentId: "pi_inbox_" + index,
            plan: "monthly",
            usdCents: 999,
            periodStart: at - 100000,
            periodEnd: at - 10000,
            paidAt: at - 5000,
          },
          at - 1000,
        ),
      ).toEqual({ recorded: true, created: true });
    }
    const read = (input: unknown = {}, session = token) =>
      listExpiredSandboxInvoiceReviews(db, session, input, now);
    expect(await read({ limit: 101 })).toBeNull();
    expect(await read({ after: { observedAt: -1, invoiceId: "invalid" } })).toBeNull();
    expect(await read({}, playerToken)).toBeNull();
    expect(await read({}, "bad")).toBeNull();
    const page = await read({ limit: 1 });
    expect(page?.items.map((row) => row.invoiceId)).toEqual(["in_inbox_0"]);
    expect(page?.nextCursor).toEqual({ observedAt: at - 1000, invoiceId: "in_inbox_0" });
    expect(await read({ limit: 1, after: page?.nextCursor })).toMatchObject({
      items: [{ invoiceId: "in_inbox_2", usdCents: 999 }],
      nextCursor: null,
    });
    expect(await read({ after: { observedAt: at, invoiceId: "in_inbox_2" } })).toEqual({
      items: [],
      nextCursor: null,
    });
    await db
      .prepare("UPDATE auth_web_sessions SET created_at=? WHERE id='inbox-staff-session'")
      .bind(at - 301000)
      .run();
    expect(await read()).toBeNull();
    await db
      .prepare("UPDATE auth_web_sessions SET created_at=? WHERE id='inbox-staff-session'")
      .bind(at - 1000)
      .run();
    await flags(0);
    expect(await read()).toBeNull();
    await flags(1);
    const resolution = {
      invoiceId: "in_inbox_0",
      refundId: "re_inbox_0",
      reason: "Verified completed full refund",
    };
    const refund = {
      id: resolution.refundId,
      object: "refund",
      status: "succeeded",
      currency: "usd",
      amount: 999,
      charge: "ch_inbox_0",
      payment_intent: "pi_inbox_0",
      created: (at - 4000) / 1000,
    };
    const charge = {
      id: refund.charge,
      object: "charge",
      livemode: false,
      status: "succeeded",
      paid: true,
      captured: true,
      refunded: true,
      disputed: false,
      currency: "usd",
      amount: 999,
      amount_captured: 999,
      amount_refunded: 999,
      payment_intent: refund.payment_intent,
      invoice: resolution.invoiceId,
    };
    let requests = 0;
    const provider = (
      refundPatch: Record<string, unknown> = {},
      chargePatch: Record<string, unknown> = {},
      accountId = "acct_synthetic",
      beforeCharge?: () => Promise<void>,
    ) =>
      (async (url, init) => {
        requests++;
        expect(init?.method).toBe("GET");
        expect(init?.redirect).toBe("error");
        expect(new Headers(init?.headers).get("Stripe-Version")).toBe("2024-06-20");
        if (url === "https://api.stripe.com/v1/account") return Response.json({ id: accountId });
        if (url === "https://api.stripe.com/v1/refunds/" + refund.id)
          return Response.json({ ...refund, ...refundPatch });
        if (url === "https://api.stripe.com/v1/charges/" + charge.id) {
          await beforeCharge?.();
          return Response.json({ ...charge, ...chargePatch });
        }
        throw new Error("Unexpected provider request");
      }) as typeof fetch;
    const resolve = (
      input: unknown = resolution,
      fetcher = provider(),
      session = token,
      accountId = "acct_synthetic",
    ) =>
      resolveRefundedSandboxInvoiceReview(db, session, input, {
        apiKey: "sk_test_example",
        expectedAccountId: accountId,
        fetcher,
        clock: () => now,
      });
    expect(await resolve(resolution, provider(), playerToken)).toBeNull();
    expect(await resolve({ ...resolution, invoiceId: "in_inbox_1" })).toBeNull();
    expect(await resolve({ ...resolution, reason: " " })).toBeNull();
    expect(await resolve({ ...resolution, refundId: "invalid" })).toBeNull();
    expect(await resolve(resolution, provider(), token, "acct_other")).toBeNull();
    expect(requests).toBe(0);
    for (const [refundPatch, chargePatch, account] of [
      [{ status: "pending" }, {}, "acct_synthetic"],
      [{ amount: 500 }, {}, "acct_synthetic"],
      [{ payment_intent: "pi_other" }, {}, "acct_synthetic"],
      [{}, { livemode: true }, "acct_synthetic"],
      [{}, { disputed: true }, "acct_synthetic"],
      [{}, { invoice: "in_other" }, "acct_synthetic"],
      [{}, { amount_refunded: 500 }, "acct_synthetic"],
      [{}, {}, "acct_other"],
    ] as const) {
      await expect(
        resolve(resolution, provider(refundPatch, chargePatch, account)),
      ).rejects.toThrow("Full sandbox invoice refund could not be verified");
    }
    expect(await resolve(resolution, provider({ created: (at - 6000) / 1000 }))).toBeNull();
    expect(await resolve(resolution, provider({ created: (at + 1000) / 1000 }))).toBeNull();
    expect(
      await resolve(
        resolution,
        provider({}, {}, "acct_synthetic", () => flags(0)),
      ),
    ).toBeNull();
    await flags(1);
    const simultaneous = await Promise.all(Array.from({ length: 4 }, () => resolve()));
    expect(simultaneous.filter(Boolean)).toEqual([
      { invoiceId: resolution.invoiceId, refundId: refund.id, resolvedAt: at },
    ]);
    expect(await resolve()).toBeNull();
    expect(await read()).toMatchObject({ items: [{ invoiceId: "in_inbox_2" }], nextCursor: null });
    expect(
      await db
        .prepare(
          "SELECT invoice_id AS invoiceId,refund_id AS refundId,actor_id AS actorId,reason FROM stripe_sandbox_expired_invoice_resolutions",
        )
        .all()
        .then((r) => r.results),
    ).toEqual([
      {
        invoiceId: resolution.invoiceId,
        refundId: refund.id,
        actorId: actor,
        reason: resolution.reason,
      },
    ]);
    await expect(
      db.prepare("UPDATE stripe_sandbox_expired_invoice_resolutions SET reason='changed'").run(),
    ).rejects.toThrow("invoice resolution is immutable");
    await expect(
      db.prepare("DELETE FROM stripe_sandbox_expired_invoice_resolutions").run(),
    ).rejects.toThrow("invoice resolution is immutable");
    await db
      .prepare("UPDATE staff_role_assignments SET revoked_at=? WHERE user_id=?")
      .bind(at, actor)
      .run();
    expect(await read()).toBeNull();
    expect(
      await db
        .prepare("SELECT count(*) AS total FROM stripe_sandbox_expired_invoice_reviews")
        .first(),
    ).toEqual({ total: 3 });
    expect(
      await db
        .prepare(
          "SELECT count(*) AS total FROM billing_wallets WHERE user_id IN ('inbox-finance','inbox-customer')",
        )
        .first(),
    ).toEqual({ total: 0 });
  });
});
