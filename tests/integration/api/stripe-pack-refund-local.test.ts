import { applyVerifiedSandboxPackDispute } from "@/worker/lib/billing/stripe-pack-dispute";
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { applyVerifiedSandboxPackRefund } from "@/worker/lib/billing/stripe-pack-refund";
import { handleStripeWebhook, STRIPE_WEBHOOK_PATH } from "@/worker/routes/stripe-webhook";
import { fulfillVerifiedSandboxCheckout } from "@/worker/database/stripe-verified-fulfillment";
import { recordStripeCheckoutIntent } from "@/worker/database/stripe-checkout-intents";
import { refreshBillingGrants } from "@/worker/database/billing-grants";
import { createBillingReservationStore } from "@/worker/database/billing-reservations";
import { settleBillingReservation } from "@/worker/database/billing-settlements";

const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(
  require.resolve("wrangler/package.json"),
)("miniflare");
const account = "acct_expected";
const secret = "whsec_synthetic_fixture";
const now = new Date(Date.now() - 10000);
const fixture = (name: string) => ({
  refund: {
    id: "re_" + name,
    object: "refund",
    status: "succeeded",
    currency: "usd",
    amount: 500,
    charge: "ch_" + name,
    payment_intent: "pi_" + name,
    created: Math.floor(now.getTime() / 1000),
  },
  charge: {
    id: "ch_" + name,
    object: "charge",
    livemode: false,
    status: "succeeded",
    currency: "usd",
    paid: true,
    captured: true,
    refunded: true,
    disputed: false,
    invoice: null,
    amount: 500,
    amount_captured: 500,
    amount_refunded: 500,
    payment_intent: "pi_" + name,
  },
  session: {
    id: "cs_test_" + name,
    object: "checkout.session",
    livemode: false,
    mode: "payment",
    status: "complete",
    payment_status: "paid",
    currency: "usd",
    amount_total: 500,
    payment_intent: "pi_" + name,
  },
});
type Fixture = ReturnType<typeof fixture>;
type Patch = {
  refund?: Record<string, unknown>;
  dispute?: Record<string, unknown>;
  charge?: Record<string, unknown>;
  session?: Record<string, unknown>;
  list?: Record<string, unknown>;
  account?: string;
  fail?: boolean;
};
function provider(f: Fixture, p: Patch = {}) {
  const mock = vi.fn(async (url: string, init?: RequestInit) => {
    expect(init?.method).toBe("GET");
    expect(init?.redirect).toBe("error");
    expect(new Headers(init?.headers).get("Stripe-Version")).toBe("2024-06-20");
    if (p.fail) return new Response(null, { status: 503 });
    const u = new URL(url);
    expect(u.origin).toBe("https://api.stripe.com");
    if (u.pathname === "/v1/account") return Response.json({ id: p.account ?? account });
    if (u.pathname === "/v1/refunds/" + f.refund.id)
      return Response.json({ ...f.refund, ...p.refund });
    if (u.pathname === "/v1/disputes/du_" + f.refund.id.slice(3))
      return Response.json({
        id: "du_" + f.refund.id.slice(3),
        object: "dispute",
        livemode: false,
        status: "needs_response",
        reason: "fraudulent",
        charge: f.charge.id,
        payment_intent: f.refund.payment_intent,
        currency: "usd",
        amount: f.refund.amount,
        created: f.refund.created,
        ...p.dispute,
      });
    if (u.pathname === "/v1/charges/" + f.charge.id)
      return Response.json({ ...f.charge, ...p.charge });
    if (u.pathname === "/v1/checkout/sessions") {
      expect(u.searchParams.get("payment_intent")).toBe(f.refund.payment_intent);
      expect(u.searchParams.get("limit")).toBe("2");
      return Response.json({
        object: "list",
        has_more: false,
        data: [{ ...f.session, ...p.session }],
        ...p.list,
      });
    }
    throw new Error("Unexpected Stripe request");
  });
  return mock;
}

describe("verified sandbox pack refund webhooks and ledger", () => {
  let mf: InstanceType<typeof Miniflare>;
  let db: D1Database;
  const run = (sql: string, ...args: (string | number)[]) =>
    db
      .prepare(sql)
      .bind(...args)
      .run();
  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        host: "127.0.0.1",
        port: 0,
        cf: false,
        workers: [
          {
            name: "sandbox-refund-local",
            modules: true,
            script: "export default { fetch() { return new Response('local'); } }",
            compatibilityDate: "2025-10-08",
            d1Databases: { DB: "sandbox-refund-isolated" },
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
      "0040_billing_grants_settlement.sql",
      "0042_billing_purchases.sql",
      "0043_billing_purchase_reversals.sql",
      "0044_billing_restrictions.sql",
      "0047_stripe_sandbox_events.sql",
      "0048_stripe_sandbox_checkout_intents.sql",
      "0054_stripe_sandbox_pack_disputes.sql",
    ]) {
      const sql = readFileSync(new URL("../../../migrations/" + name, import.meta.url), "utf8");
      const chunks = name.startsWith("0001")
        ? sql.replace(/^--.*$/gm, "").split(";")
        : sql.split("--> statement-breakpoint");
      await db.batch(
        chunks
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => db.prepare(s)),
      );
    }
    for (const user of [
      "credit-user",
      "shard-user",
      "other-user",
      "lifetime-user",
      "retry-user",
      "dispute-user",
      "won-user",
      "conflict-user",
      "general-user",
    ])
      await run("INSERT INTO users(id,display_name) VALUES(?,?)", user, user);
  }, 60000);
  afterAll(async () => {
    vi.unstubAllGlobals();
    await mf?.dispose();
  });
  async function buy(
    f: Fixture,
    userId: string,
    kind: "credits" | "shards" | "lifetime" = "credits",
    usdCents = 500,
  ) {
    await recordStripeCheckoutIntent(db, {
      checkoutSessionId: f.session.id,
      userId,
      kind,
      usdCents,
      createdAt: now.getTime(),
    });
    await fulfillVerifiedSandboxCheckout(
      db,
      {
        sessionId: f.session.id,
        paymentIntentId: f.refund.payment_intent,
        accountId: account,
        livemode: false,
        paymentStatus: "paid",
        currency: "usd",
        amountTotal: usdCents,
      },
      account,
      now,
    );
  }
  const read = (userId: string) =>
    db
      .prepare(
        "SELECT daily,accumulated,purchased,shards,restricted FROM billing_wallets WHERE user_id=?",
      )
      .bind(userId)
      .first();
  const reconcile = (f: Fixture, p: Patch = {}, override: Record<string, unknown> = {}) =>
    applyVerifiedSandboxPackRefund({
      db,
      apiKey: "sk_test_fixture",
      expectedAccountId: account,
      refundId: f.refund.id,
      fetcher: provider(f, p) as unknown as typeof fetch,
      ...override,
    });
  async function deliver(
    f: Fixture,
    eventId: string,
    type = "refund.created",
    p: Patch = {},
    environment = "test",
    eventPatch: Record<string, unknown> = {},
  ) {
    const mock = provider(f, p);
    const original = globalThis.fetch;
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://api.stripe.com/")) return mock(url, init);
      return original(input, init);
    });
    try {
      const body = JSON.stringify({
        id: eventId,
        object: "event",
        type,
        livemode: false,
        created: Math.floor(now.getTime() / 1000),
        data: {
          object: {
            id: f.refund.id,
            payment_intent: "pi_spoofed",
            amount: 1,
            metadata: { userId: "other-user" },
          },
        },
        ...eventPatch,
      });
      const stamp = Math.floor(Date.now() / 1000);
      const signature = createHmac("sha256", secret)
        .update(stamp + "." + body)
        .digest("hex");
      return await handleStripeWebhook(
        new Request("https://example.test" + STRIPE_WEBHOOK_PATH, {
          method: "POST",
          body,
          headers: { "Stripe-Signature": "t=" + stamp + ",v1=" + signature },
        }),
        {
          DB: db,
          STRIPE_SANDBOX_SECRET_KEY: "sk_test_fixture",
          STRIPE_SANDBOX_ACCOUNT_ID: account,
          STRIPE_SANDBOX_WEBHOOK_SECRET: secret,
        } as unknown as Env,
        environment,
      );
    } finally {
      vi.unstubAllGlobals();
    }
  }
  it("reconciles signed full credit refunds exactly once, preserves unrelated shards and recovers debt", async () => {
    const f = fixture("credits001");
    await buy(f, "credit-user");
    await buy(fixture("extra_shards"), "credit-user", "shards");
    await refreshBillingGrants(db, "credit-user", now);
    const reserved = await createBillingReservationStore(db).reserve({
      userId: "credit-user",
      operationId: "used",
      amount: 1000,
      now,
    });
    expect(reserved).toMatchObject({ dailyDelta: -200, purchasedDelta: -800 });
    await settleBillingReservation(db, {
      userId: "credit-user",
      operationId: "used",
      actual: 1000,
      now,
    });
    expect(await read("credit-user")).toMatchObject({ daily: 0, purchased: 4200, shards: 550 });
    expect((await deliver(f, "evt_credit_refund")).status).toBe(200);
    expect((await deliver(f, "evt_credit_refund")).status).toBe(200);
    expect((await deliver(f, "evt_credit_update", "refund.updated")).status).toBe(200);
    expect((await deliver(f, "evt_credit_legacy", "charge.refund.updated")).status).toBe(200);
    expect(await read("credit-user")).toEqual({
      daily: 0,
      accumulated: 0,
      purchased: -800,
      shards: 550,
      restricted: 0,
    });
    expect(
      await db
        .prepare(
          "SELECT reversal_id AS id,reason FROM billing_purchase_reversals WHERE transaction_id=?",
        )
        .bind("stripe:" + f.refund.payment_intent)
        .first(),
    ).toEqual({ id: "stripe:" + f.refund.id, reason: "refund" });
    expect(
      await createBillingReservationStore(db).reserve({
        userId: "credit-user",
        operationId: "debt-spend",
        amount: 1,
        now,
      }),
    ).toBeNull();
    await buy(fixture("new_pack"), "credit-user");
    expect(await read("credit-user")).toMatchObject({ purchased: 4200, shards: 550 });
  });
  it("handles concurrent shard reversals once and preserves separate AI balances", async () => {
    const f = fixture("shards001");
    await buy(f, "shard-user", "shards");
    await buy(fixture("other_credits"), "shard-user");
    const results = await Promise.all(Array.from({ length: 8 }, () => reconcile(f)));
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await read("shard-user")).toMatchObject({ purchased: 5000, shards: 0, restricted: 0 });
    expect(
      await db
        .prepare("SELECT count(*) AS n FROM billing_purchase_reversals WHERE transaction_id=?")
        .bind("stripe:" + f.refund.payment_intent)
        .first(),
    ).toEqual({ n: 1 });
  });
  it("fails closed for provider, payment, checkout and ownership mismatch", async () => {
    const f = fixture("other001");
    await buy(f, "other-user");
    const before = await read("other-user");
    const patches: Patch[] = [
      { fail: true },
      { account: "acct_wrong" },
      { refund: { id: "re_wrong" } },
      { refund: { status: "pending" } },
      { refund: { status: "failed" } },
      { refund: { currency: "eur" } },
      { refund: { amount: 250 } },
      { refund: { created: Math.floor(Date.now() / 1000) + 86400 } },
      { charge: { livemode: true } },
      { charge: { disputed: true } },
      { charge: { invoice: "in_other" } },
      { charge: { payment_intent: "pi_other" } },
      { charge: { amount_refunded: 250 } },
      { charge: { captured: false } },
      { charge: { amount_captured: 250 } },
      { charge: { id: "ch_other" } },
      { list: { has_more: true } },
      { list: { data: [] } },
      { list: { data: [f.session, f.session] } },
      { session: { livemode: true } },
      { session: { status: "open" } },
      { session: { payment_status: "unpaid" } },
      { session: { mode: "subscription" } },
      { session: { id: "cs_test_unknown" } },
      { session: { payment_intent: "pi_other" } },
      { session: { amount_total: 1000 } },
    ];
    for (const p of patches)
      await expect(reconcile(f, p)).rejects.toThrow("Sandbox pack refund could not be reconciled");
    await expect(reconcile(f, {}, { apiKey: "sk_live_fixture" })).rejects.toThrow(
      "Invalid sandbox refund configuration",
    );
    const controller = new AbortController();
    controller.abort();
    await expect(reconcile(f, {}, { signal: controller.signal })).rejects.toThrow(
      "Sandbox pack refund could not be reconciled",
    );
    const foreign = fixture("foreign001");
    await recordStripeCheckoutIntent(db, {
      checkoutSessionId: foreign.session.id,
      userId: "credit-user",
      kind: "credits",
      usdCents: 500,
      createdAt: now.getTime(),
    });
    await expect(reconcile(f, { session: { id: foreign.session.id } })).rejects.toThrow();
    expect(
      (await deliver(f, "evt_bad_partial", "refund.created", { refund: { amount: 1 } })).status,
    ).toBe(503);
    expect(
      (await deliver(f, "evt_wrong_acct", "refund.created", {}, "test", { account: "acct_other" }))
        .status,
    ).toBe(503);
    expect((await deliver(f, "evt_unsupported", "charge.refunded")).status).toBe(503);
    expect(
      (await deliver(f, "evt_live_event", "refund.created", {}, "test", { livemode: true })).status,
    ).toBe(400);
    expect((await deliver(f, "evt_prod_event", "refund.created", {}, "production")).status).toBe(
      404,
    );
    expect(await read("other-user")).toEqual(before);
  });
  it("does not acknowledge out-of-order refunds before purchase fulfillment, then retries successfully", async () => {
    const f = fixture("retry001");
    await recordStripeCheckoutIntent(db, {
      checkoutSessionId: f.session.id,
      userId: "retry-user",
      kind: "credits",
      usdCents: 500,
      createdAt: now.getTime(),
    });
    expect((await deliver(f, "evt_retry_refund")).status).toBe(503);
    expect(await read("retry-user")).toBeNull();
    await buy(f, "retry-user");
    expect((await deliver(f, "evt_retry_refund")).status).toBe(200);
    expect(await read("retry-user")).toMatchObject({ purchased: 0 });
    expect(
      (
        await deliver(f, "evt_retry_refund", "refund.created", {}, "test", {
          created: Math.floor(now.getTime() / 1000) + 1,
        })
      ).status,
    ).toBe(503);
  });
  it("does not reverse Lifetime access through the pack refund path", async () => {
    const f = fixture("lifetime001");
    f.refund.amount = 39999;
    f.charge.amount = 39999;
    f.charge.amount_captured = 39999;
    f.charge.amount_refunded = 39999;
    f.session.amount_total = 39999;
    await buy(f, "lifetime-user", "lifetime", 39999);
    await expect(reconcile(f)).rejects.toThrow();
    expect(await read("lifetime-user")).toMatchObject({ accumulated: 100000 });
    expect(
      await db
        .prepare("SELECT plan FROM billing_entitlements WHERE user_id='lifetime-user'")
        .first(),
    ).toEqual({ plan: "lifetime" });
  });
  const disputePatch = (status = "needs_response", reason = "fraudulent"): Patch => ({
    dispute: { status, reason },
    charge: { disputed: true, refunded: false, amount_refunded: 0 },
  });
  const disputeKey = (f: Fixture) => "du_" + f.refund.id.slice(3);
  const reconcileDispute = (
    f: Fixture,
    p: Patch = disputePatch(),
    override: Record<string, unknown> = {},
  ) =>
    applyVerifiedSandboxPackDispute({
      db,
      apiKey: "sk_test_fixture",
      expectedAccountId: account,
      disputeId: disputeKey(f),
      fetcher: provider(f, p) as unknown as typeof fetch,
      ...override,
    });
  const disputeEvent = (
    f: Fixture,
    eventId: string,
    type: string,
    p: Patch = disputePatch(),
    environment = "test",
    extra: Record<string, unknown> = {},
  ) =>
    deliver(f, eventId, type, p, environment, {
      data: {
        object: {
          id: disputeKey(f),
          status: "spoofed",
          amount: 1,
          metadata: { userId: "other-user" },
        },
      },
      ...extra,
    });
  it("records fraudulent disputes once, restricts financial activity, and reverses only a confirmed full loss", async () => {
    const f = fixture("dispute001");
    await buy(f, "dispute-user");
    await buy(fixture("dispute_shards"), "dispute-user", "shards");
    await refreshBillingGrants(db, "dispute-user", now);
    await createBillingReservationStore(db).reserve({
      userId: "dispute-user",
      operationId: "spent",
      amount: 1000,
      now,
    });
    await settleBillingReservation(db, {
      userId: "dispute-user",
      operationId: "spent",
      actual: 1000,
      now,
    });
    expect((await disputeEvent(f, "evt_dispute_open", "charge.dispute.created")).status).toBe(200);
    expect((await disputeEvent(f, "evt_dispute_open", "charge.dispute.created")).status).toBe(200);
    expect(await read("dispute-user")).toMatchObject({
      purchased: 4200,
      shards: 550,
      restricted: 1,
    });
    expect(
      await db
        .prepare("SELECT count(*) AS n FROM billing_purchase_reversals WHERE transaction_id=?")
        .bind("stripe:" + f.refund.payment_intent)
        .first(),
    ).toEqual({ n: 0 });
    expect(
      await db
        .prepare(
          "SELECT actor_id AS actorId,restricted FROM billing_restriction_audit WHERE user_id='dispute-user'",
        )
        .first(),
    ).toEqual({ actorId: "system:stripe-sandbox-dispute", restricted: 1 });
    // The separate staff authorization integration tests exercise the lift command.
    // Insert its approved audit record here to model a completed staff review.
    await run(
      "INSERT INTO billing_restriction_audit(id,user_id,actor_id,restricted,reason,created_at) VALUES (?,?,?,?,?,?)",
      "fixture-lift",
      "dispute-user",
      "fixture-staff",
      0,
      "Reviewed fixture",
      Date.now(),
    );
    expect(
      (
        await disputeEvent(
          f,
          "evt_dispute_review",
          "charge.dispute.updated",
          disputePatch("under_review"),
        )
      ).status,
    ).toBe(200);
    expect(await read("dispute-user")).toMatchObject({ purchased: 4200, restricted: 0 });
    const results = await Promise.all(
      Array.from({ length: 6 }, () => reconcileDispute(f, disputePatch("lost"))),
    );
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await read("dispute-user")).toMatchObject({
      purchased: -800,
      shards: 550,
      restricted: 0,
    });
    expect(
      (await disputeEvent(f, "evt_dispute_closed", "charge.dispute.closed", disputePatch("lost")))
        .status,
    ).toBe(200);
    expect(
      (await disputeEvent(f, "evt_dispute_open", "charge.dispute.created", disputePatch("lost")))
        .status,
    ).toBe(200);
    expect(
      await db
        .prepare(
          "SELECT reversal_id AS id,reason FROM billing_purchase_reversals WHERE transaction_id=?",
        )
        .bind("stripe:" + f.refund.payment_intent)
        .first(),
    ).toEqual({ id: "stripe:" + disputeKey(f), reason: "chargeback" });
    expect(
      await db
        .prepare("SELECT count(*) AS n FROM stripe_sandbox_pack_disputes WHERE dispute_id=?")
        .bind(disputeKey(f))
        .first(),
    ).toEqual({ n: 3 });
    await expect(reconcileDispute(f, disputePatch("won"))).rejects.toThrow(
      "Sandbox pack dispute could not be reconciled",
    );
    await expect(reconcileDispute(f, disputePatch("needs_response"))).rejects.toThrow();
    await expect(
      run(
        "UPDATE stripe_sandbox_pack_disputes SET reason='general' WHERE dispute_id=?",
        disputeKey(f),
      ),
    ).rejects.toThrow("dispute evidence is immutable");
    await expect(
      run("DELETE FROM stripe_sandbox_pack_disputes WHERE dispute_id=?", disputeKey(f)),
    ).rejects.toThrow("dispute evidence is immutable");
  });
  it("does not debit won or ordinary open disputes or automatically lift restrictions", async () => {
    const f = fixture("won0001");
    await buy(f, "won-user", "shards");
    expect(await reconcileDispute(f)).toEqual({ created: true, status: "needs_response" });
    expect(
      (
        await disputeEvent(
          f,
          "evt_dispute_won",
          "charge.dispute.funds_reinstated",
          disputePatch("won"),
        )
      ).status,
    ).toBe(200);
    expect(await read("won-user")).toMatchObject({ shards: 550, restricted: 1 });
    const ordinary = fixture("general001");
    await buy(ordinary, "general-user");
    expect(await reconcileDispute(ordinary, disputePatch("needs_response", "general"))).toEqual({
      created: true,
      status: "needs_response",
    });
    expect(await read("general-user")).toMatchObject({ purchased: 5000, restricted: 0 });
    expect(
      (
        await disputeEvent(
          ordinary,
          "evt_general_lost",
          "charge.dispute.funds_withdrawn",
          disputePatch("lost", "general"),
        )
      ).status,
    ).toBe(200);
    expect(await read("general-user")).toMatchObject({ purchased: 0, restricted: 0 });
  });
  it("rejects mismatched or unsupported disputes and conflicting reversals without mutating wallets", async () => {
    const f = fixture("conflict001");
    await buy(f, "conflict-user");
    const before = await read("conflict-user");
    const base = disputePatch();
    for (const patch of [
      { ...base, fail: true },
      { ...base, account: "acct_other" },
      { ...base, dispute: { ...base.dispute, id: "du_other" } },
      { ...base, dispute: { ...base.dispute, status: "warning_needs_response" } },
      { ...base, dispute: { ...base.dispute, livemode: true } },
      { ...base, dispute: { ...base.dispute, amount: 250 } },
      { ...base, dispute: { ...base.dispute, created: Math.floor(Date.now() / 1000) + 86400 } },
      { ...base, charge: { ...base.charge, invoice: "in_other" } },
      { ...base, charge: { ...base.charge, payment_intent: "pi_other" } },
      { ...base, charge: { ...base.charge, id: "ch_other" } },
      { ...base, charge: { ...base.charge, amount_captured: 250 } },
      { ...base, charge: { ...base.charge, amount_refunded: 10 } },
      { ...base, session: { payment_intent: "pi_other" } },
      { ...base, session: { amount_total: 1000 } },
      { ...base, session: { id: "cs_test_unknown" } },
      { ...base, list: { has_more: true } },
    ])
      await expect(reconcileDispute(f, patch)).rejects.toThrow(
        "Sandbox pack dispute could not be reconciled",
      );
    await expect(reconcileDispute(f, base, { apiKey: "sk_live_fixture" })).rejects.toThrow(
      "Invalid sandbox dispute configuration",
    );
    await expect(reconcileDispute(f, base, { disputeId: "wrong" })).rejects.toThrow(
      "Invalid sandbox dispute configuration",
    );
    const controller = new AbortController();
    controller.abort();
    await expect(reconcileDispute(f, base, { signal: controller.signal })).rejects.toThrow();
    expect(
      (
        await disputeEvent(f, "evt_wrong_dispute_acct", "charge.dispute.created", base, "test", {
          account: "acct_other",
        })
      ).status,
    ).toBe(503);
    expect(
      (await disputeEvent(f, "evt_prod_dispute", "charge.dispute.created", base, "production"))
        .status,
    ).toBe(404);
    expect(await read("conflict-user")).toEqual(before);
    await reconcile(f);
    expect(await read("conflict-user")).toMatchObject({ purchased: 0 });
    await expect(reconcileDispute(f, disputePatch("lost"))).rejects.toThrow(
      "Sandbox pack dispute could not be reconciled",
    );
    expect(
      await db
        .prepare("SELECT count(*) AS n FROM stripe_sandbox_pack_disputes WHERE dispute_id=?")
        .bind(disputeKey(f))
        .first(),
    ).toEqual({ n: 0 });
    expect(await read("conflict-user")).toMatchObject({ purchased: 0, restricted: 0 });
    await expect(reconcileDispute(fixture("unfulfilled01"))).rejects.toThrow();
  });
});
