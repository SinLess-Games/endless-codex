import { entitlementAccess, type Entitlement } from "@/shared/billing/subscription-lifecycle";
import { createHmac } from "node:crypto";
import { STRIPE_WEBHOOK_PATH } from "@/worker/routes/stripe-webhook";
import { createApp } from "@/worker/app";
import { BILLING_REVIEW_QUEUED_EVENT } from "@/worker/lib/observability/billing-review";
import { consumeOtlpBatch, DEV_OTLP_QUEUE_NAME } from "@/worker/lib/observability/otlp-queue";
import type { LogRecord } from "@/worker/lib/observability/logger";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { applyVerifiedSandboxInvoiceTransition } from "@/worker/database/stripe-invoice-transitions";
import { recordStripeCheckoutIntent } from "@/worker/database/stripe-checkout-intents";
import { recordSandboxSubscriptionOwnership } from "@/worker/database/stripe-subscription-ownership";
import { verifySandboxSubscriptionInvoiceEvent } from "@/worker/lib/billing/stripe-subscription-invoice-event";
const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const invoice = {
  id: "in_123456",
  object: "invoice",
  livemode: false,
  status: "paid",
  paid: true,
  paid_out_of_band: false,
  collection_method: "charge_automatically",
  amount_paid: 999,
  payment_intent: "pi_sandbox123" as string | null,
  attempted: true,
  attempt_count: 1,
  billing_reason: "subscription_cycle",
  status_transitions: { paid_at: 1790000010 as number | null, finalized_at: 1790000000 },
  currency: "usd",
  subscription: "sub_123456",
  customer: "cus_123456",
  lines: {
    has_more: false,
    data: [
      {
        id: "il_123456",
        type: "subscription",
        proration: false,
        quantity: 1,
        amount: 999,
        price: {
          currency: "usd",
          unit_amount: 999,
          recurring: { interval: "month", interval_count: 1 },
        },
        subscription: "sub_123456",
        period: { start: 1790000000, end: 1792600000 },
      },
    ],
  },
};
const fetcher = (data: Record<string, unknown> = {}, accountId = "acct_expected") =>
  vi.fn(async (url: string) =>
    Response.json(url.endsWith("/account") ? { id: accountId } : { ...invoice, ...data }),
  );
describe("sandbox invoice event ownership verification", () => {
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
            name: "invoice-local",
            modules: true,
            script: "export default { fetch() { return new Response('local'); } }",
            compatibilityDate: "2025-10-08",
            d1Databases: { DB: "invoice-isolated" },
            outboundService: () => {
              throw new Error("Outbound network forbidden");
            },
          },
        ],
      }),
    );
    db = await mf.getD1Database("DB");
    await db.prepare("CREATE TABLE users(id TEXT PRIMARY KEY NOT NULL)").run();
    await db.prepare("INSERT INTO users(id) VALUES ('user_one')").run();
    for (const name of [
      "0039_billing_wallet_foundation.sql",
      "0040_billing_grants_settlement.sql",
      "0041_billing_recovery.sql",
      "0047_stripe_sandbox_events.sql",
      "0048_stripe_sandbox_checkout_intents.sql",
      "0049_stripe_sandbox_subscription_ownership.sql",
      "0050_stripe_sandbox_invoice_transitions.sql",
      "0051_stripe_sandbox_late_invoice_reactivations.sql",
      "0052_stripe_sandbox_expired_invoice_reviews.sql",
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
      checkoutSessionId: "cs_test_123456",
      userId: "user_one",
      kind: "monthly",
      usdCents: 999,
      createdAt: 1800000000000,
    });
    await recordSandboxSubscriptionOwnership(db, {
      subscriptionId: "sub_123456",
      customerId: "cus_123456",
      checkoutSessionId: "cs_test_123456",
      userId: "user_one",
      plan: "monthly",
      usdCents: 999,
      createdAt: 1800000000000,
    });
  });
  afterAll(async () => {
    await mf?.dispose();
  });
  const check = (
    eventType: "invoice.paid" | "invoice.payment_failed",
    fetch: ReturnType<typeof fetcher>,
  ) =>
    verifySandboxSubscriptionInvoiceEvent({
      db,
      apiKey: "sk_test_example",
      expectedAccountId: "acct_expected",
      invoiceId: "in_123456",
      eventType,
      fetcher: fetch as typeof globalThis.fetch,
    });
  it("verifies paid and failed invoice status for original subscription owner", async () => {
    expect(await check("invoice.paid", fetcher())).toMatchObject({
      userId: "user_one",
      plan: "monthly",
    });
    expect(
      await check("invoice.payment_failed", fetcher({ status: "open", paid: false })),
    ).toMatchObject({ userId: "user_one", status: "open" });
  });
  it("rejects account, customer, subscription, and invoice-state mismatches", async () => {
    await expect(check("invoice.paid", fetcher({}, "acct_other"))).rejects.toThrow();
    for (const patch of [
      { billing_reason: "manual" },
      { paid_out_of_band: true },
      { amount_paid: 0 },
      { payment_intent: null },
      { lines: { ...invoice.lines, data: [{ ...invoice.lines.data[0], proration: true }] } },
      { lines: { ...invoice.lines, data: [{ ...invoice.lines.data[0], amount: 1000 }] } },
      { customer: "cus_other" },
      { subscription: "sub_other" },
      { status: "open", paid: false },
    ])
      await expect(check("invoice.paid", fetcher(patch))).rejects.toThrow();
    await expect(check("invoice.payment_failed", fetcher())).resolves.toMatchObject({
      alreadyPaid: true,
    });
    await expect(
      check("invoice.payment_failed", fetcher({ status: "open", paid: false, attempt_count: 0 })),
    ).rejects.toThrow();
  });
  it("applies paid invoice once, ignores stale renewal and opens grace on failure", async () => {
    const paid = {
      invoiceId: "in_paid_1234",
      subscriptionId: "sub_123456",
      userId: "user_one",
      kind: "paid" as const,
      periodStart: 1790000000000,
      periodEnd: 1792600000000,
      processedAt: 1790000000000,
    };
    expect(await applyVerifiedSandboxInvoiceTransition(db, paid)).toEqual({ created: true });
    expect(await applyVerifiedSandboxInvoiceTransition(db, paid)).toEqual({ created: false });
    expect(
      (
        await db
          .prepare(
            "SELECT paid_until AS paidUntil FROM billing_entitlements WHERE user_id='user_one'",
          )
          .first<{ paidUntil: number }>()
      )?.paidUntil,
    ).toBe(paid.periodEnd);
    await expect(
      applyVerifiedSandboxInvoiceTransition(db, { ...paid, kind: "failed" }),
    ).rejects.toThrow();
    const stale = {
      ...paid,
      invoiceId: "in_stale_1234",
      periodStart: 1780000000000,
      periodEnd: 1782600000000,
    };
    await applyVerifiedSandboxInvoiceTransition(db, stale);
    expect(
      (
        await db
          .prepare(
            "SELECT paid_until AS paidUntil FROM billing_entitlements WHERE user_id='user_one'",
          )
          .first<{ paidUntil: number }>()
      )?.paidUntil,
    ).toBe(paid.periodEnd);
    const failure = {
      ...paid,
      invoiceId: "in_failed_1234",
      kind: "failed" as const,
      periodStart: paid.periodEnd,
      periodEnd: paid.periodEnd + 2600000000,
    };
    expect(await applyVerifiedSandboxInvoiceTransition(db, failure)).toEqual({ created: true });
    expect(
      (
        await db
          .prepare(
            "SELECT grace_until AS graceUntil FROM billing_entitlements WHERE user_id='user_one'",
          )
          .first<{ graceUntil: number }>()
      )?.graceUntil,
    ).toBe(paid.periodEnd + 604800000);
    await expect(
      applyVerifiedSandboxInvoiceTransition(db, {
        ...paid,
        invoiceId: "in_recovery_1234",
        periodStart: paid.periodEnd,
        periodEnd: failure.periodEnd,
      }),
    ).rejects.toThrow("recovery requires settlement");
  });
  it("deduplicates concurrent delivery of an already settled invoice", async () => {
    const paid = {
      invoiceId: "in_paid_1234",
      subscriptionId: "sub_123456",
      userId: "user_one",
      kind: "paid" as const,
      periodStart: 1790000000000,
      periodEnd: 1792600000000,
      processedAt: 1790000000000,
    };
    const results = await Promise.all(
      Array.from({ length: 8 }, () => applyVerifiedSandboxInvoiceTransition(db, paid)),
    );
    expect(results.every((result) => result.created === false)).toBe(true);
    const count = await db
      .prepare(
        "SELECT COUNT(*) AS total FROM stripe_sandbox_invoice_transitions WHERE invoice_id=?",
      )
      .bind(paid.invoiceId)
      .first<{ total: number }>();
    expect(count?.total).toBe(1);
  });
  it("handles paid renewal, duplicate failure, grace recovery and delayed failure through the signed route", async () => {
    const user = "user_webhook";
    const sub = "sub_webhook01";
    const boundary = 1790812800; // 2026-10-01 UTC
    await db.prepare("INSERT INTO users(id) VALUES(?)").bind(user).run();
    await recordStripeCheckoutIntent(db, {
      checkoutSessionId: "cs_test_webhook01",
      userId: user,
      kind: "monthly",
      usdCents: 999,
      createdAt: (boundary - 2700000) * 1000,
    });
    await recordSandboxSubscriptionOwnership(db, {
      subscriptionId: sub,
      customerId: invoice.customer,
      checkoutSessionId: "cs_test_webhook01",
      userId: user,
      plan: "monthly",
      usdCents: 999,
      createdAt: (boundary - 2700000) * 1000,
    });
    const realFetch = globalThis.fetch;
    let provider = { ...invoice, subscription: sub };
    vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith("https://api.stripe.com/")) return realFetch(input, init);
      expect(new Headers(init?.headers).get("Stripe-Version")).toBe("2024-06-20");
      return Response.json(url.endsWith("/account") ? { id: "acct_expected" } : provider);
    });
    const secret = "whsec_invoice_local_test";
    const observed: LogRecord[] = [];
    const billingSignals = () =>
      observed.filter((record) => record.event === BILLING_REVIEW_QUEUED_EVENT);
    const app = createApp(undefined, (record) => {
      observed.push(record);
      if (record.event === BILLING_REVIEW_QUEUED_EVENT)
        return Promise.reject(new Error("simulated telemetry exporter failure"));
    });
    const messages: unknown[] = [];
    const waits: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (promise: Promise<unknown>) => {
        waits.push(promise);
      },
    };
    const env = {
      APP_ENV: "test",
      OTLP_QUEUE_ENABLED: "true",
      OTLP_LOGS_ENABLED: "true",
      GRAFANA_OTLP_ENDPOINT: "https://otlp-gateway-test.grafana.net/otlp",
      GRAFANA_OTLP_INSTANCE_ID: "12345",
      GRAFANA_OTLP_TOKEN: "fake-only-token",
      OTLP_QUEUE: {
        send: async (body: unknown) => {
          messages.push(body);
        },
      },
      LOG_LEVEL: "error",
      DB: db,
      STRIPE_SANDBOX_SECRET_KEY: "rk_test_example",
      STRIPE_SANDBOX_ACCOUNT_ID: "acct_expected",
      STRIPE_SANDBOX_WEBHOOK_SECRET: secret,
    } as unknown as Env;
    const deliver = async (
      id: string,
      type: "invoice.paid" | "invoice.payment_failed",
      created: number,
    ) => {
      const body = JSON.stringify({
        id,
        object: "event",
        livemode: false,
        created,
        type,
        data: { object: { id: provider.id, customer: "cus_wrong_from_webhook" } },
      });
      const stamp = Math.floor(Date.now() / 1000);
      const sig = createHmac("sha256", secret)
        .update(stamp + "." + body)
        .digest("hex");
      return (
        await app.fetch(
          new Request("http://127.0.0.1" + STRIPE_WEBHOOK_PATH, {
            method: "POST",
            body,
            headers: { "Stripe-Signature": "t=" + stamp + ",v1=" + sig },
          }),
          env,
          ctx as ExecutionContext,
        )
      ).status;
    };
    const setInvoice = (id: string, start: number, end: number, paidAt: number | null) => {
      provider = {
        ...invoice,
        id,
        subscription: sub,
        status: paidAt === null ? "open" : "paid",
        paid: paidAt !== null,
        status_transitions: { paid_at: paidAt, finalized_at: start },
        lines: {
          has_more: false,
          data: [{ ...invoice.lines.data[0], subscription: sub, period: { start, end } }],
        },
      };
    };
    const read = () =>
      db
        .prepare(
          "SELECT plan,paid_until AS paidUntil,grace_until AS graceUntil FROM billing_entitlements WHERE user_id=?",
        )
        .bind(user)
        .first();
    try {
      vi.spyOn(Date, "now").mockReturnValue((boundary - 5184000 + 60) * 1000);
      setInvoice("in_webhookstarter", boundary - 5184000, boundary - 2592000, null);
      expect(
        await deliver("evt_initial_failed", "invoice.payment_failed", boundary - 5184000),
      ).toBe(200);
      expect(await read()).toBeNull();
      setInvoice(
        "in_webhookstarter",
        boundary - 5184000,
        boundary - 2592000,
        boundary - 5184000 + 60,
      );
      expect(await deliver("evt_initial_paid", "invoice.paid", boundary - 5184000 + 60)).toBe(200);
      setInvoice("in_webhookrenewal", boundary - 2592000, boundary, boundary - 2592000 + 20);
      expect(
        await Promise.all(
          Array.from({ length: 3 }, () =>
            deliver("evt_renewal_paid", "invoice.paid", boundary - 2592000 + 20),
          ),
        ),
      ).toEqual([200, 200, 200]);
      expect(await read()).toEqual({
        plan: "monthly",
        paidUntil: boundary * 1000,
        graceUntil: null,
      });
      const next = boundary + 2678400;
      setInvoice("in_webhookrecovery", boundary, next, null);
      expect(
        await deliver("evt_renewal_failed", "invoice.payment_failed", boundary - 6000000),
      ).toBe(200);
      expect(
        await deliver("evt_renewal_failed", "invoice.payment_failed", boundary - 6000000),
      ).toBe(200);
      expect(await read()).toEqual({
        plan: "monthly",
        paidUntil: boundary * 1000,
        graceUntil: (boundary + 604800) * 1000,
      });
      const recovered = boundary + 86400 + 180;
      setInvoice("in_webhookrecovery", boundary, next, recovered);
      expect(
        await Promise.all(
          Array.from({ length: 3 }, () => deliver("evt_recovered_paid", "invoice.paid", recovered)),
        ),
      ).toEqual([200, 200, 200]);
      expect(
        await deliver("evt_renewal_failed", "invoice.payment_failed", boundary - 6000000),
      ).toBe(200);
      expect(await read()).toEqual({ plan: "monthly", paidUntil: next * 1000, graceUntil: null });
      expect(
        await db
          .prepare(
            "SELECT kind,count(*) AS total FROM billing_grants WHERE user_id=? GROUP BY kind ORDER BY kind",
          )
          .bind(user)
          .all()
          .then((x) => x.results),
      ).toEqual([
        { kind: "premium-daily", total: 2 },
        { kind: "premium-monthly", total: 1 },
      ]);

      // A paid late invoice restores only the remainder, with no catch-up grants.
      const afterNext = next + 2592000;
      const deadline = next + 604800;
      const balance = () =>
        db
          .prepare("SELECT accumulated,shards FROM billing_wallets WHERE user_id=?")
          .bind(user)
          .first();
      const beforeLatePayment = await balance();
      setInvoice("in_webhooklatepayment", next, afterNext, null);
      expect(await deliver("evt_later_fail", "invoice.payment_failed", next + 60)).toBe(200);
      const expired = (await read()) as Entitlement;
      expect(entitlementAccess(expired, deadline * 1000 - 1)).toMatchObject({
        premium: true,
        inGrace: true,
      });
      expect(entitlementAccess(expired, deadline * 1000)).toEqual({
        plan: "free",
        premium: false,
        inGrace: false,
      });
      const paidLate = deadline + 86400;
      setInvoice("in_webhooklatepayment", next, afterNext, paidLate);
      vi.mocked(Date.now).mockReturnValue(paidLate * 1000);
      expect(
        await Promise.all(
          Array.from({ length: 4 }, () => deliver("evt_late_pmt", "invoice.paid", paidLate)),
        ),
      ).toEqual([200, 200, 200, 200]);
      expect(await deliver("evt_later_fail", "invoice.payment_failed", next + 60)).toBe(200);
      const resumed = (await read()) as Entitlement;
      expect(resumed).toEqual({ plan: "monthly", paidUntil: afterNext * 1000, graceUntil: null });
      expect(entitlementAccess(resumed, paidLate * 1000)).toMatchObject({
        premium: true,
        inGrace: false,
      });
      expect(entitlementAccess(resumed, afterNext * 1000)).toMatchObject({
        plan: "free",
        premium: false,
      });
      expect(await balance()).toEqual(beforeLatePayment);
      expect(
        await db
          .prepare(
            "SELECT COUNT(*) AS total FROM stripe_sandbox_late_invoice_reactivations WHERE user_id=?",
          )
          .bind(user)
          .first("total"),
      ).toBe(1);
      expect(
        await db
          .prepare("SELECT COUNT(*) AS total FROM billing_grants WHERE user_id=?")
          .bind(user)
          .first("total"),
      ).toBe(3);

      // When the paid period is over, acknowledge only a durable staff review,
      // without altering access or any wallet records.
      const finalEnd = afterNext + 2592000;
      setInvoice("in_webhookexpiredperiod", afterNext, finalEnd, null);
      expect(await deliver("evt_expired_fail", "invoice.payment_failed", afterNext + 60)).toBe(200);
      const previous = await read();
      setInvoice("in_webhookexpiredperiod", afterNext, finalEnd, afterNext + 8 * 86400);
      vi.mocked(Date.now).mockReturnValue(finalEnd * 1000);
      await db
        .prepare(
          "CREATE TRIGGER test_expired_review_unavailable BEFORE INSERT ON stripe_sandbox_expired_invoice_reviews BEGIN SELECT RAISE(ABORT,'review unavailable'); END",
        )
        .run();
      expect(await deliver("evt_expired_pmt", "invoice.paid", afterNext + 8 * 86400)).toBe(503);
      const queue = () =>
        db
          .prepare(
            "SELECT invoice_id AS invoiceId,user_id AS userId,account_id AS accountId,payment_intent_id AS paymentIntentId,usd_cents AS usdCents,reason FROM stripe_sandbox_expired_invoice_reviews WHERE user_id=?",
          )
          .bind(user)
          .all()
          .then((x) => x.results);
      expect(await queue()).toEqual([]);
      expect(billingSignals()).toEqual([]);
      expect(messages).toHaveLength(0);
      await db.prepare("DROP TRIGGER test_expired_review_unavailable").run();
      expect(
        await Promise.all(
          Array.from({ length: 4 }, (_, i) =>
            deliver(
              i === 0 ? "evt_expired_pmt" : "evt_expired_new_" + i,
              "invoice.paid",
              afterNext + 8 * 86400,
            ),
          ),
        ),
      ).toEqual([200, 200, 200, 200]);
      expect(await deliver("evt_expired_pmt", "invoice.paid", afterNext + 8 * 86400)).toBe(200);
      expect(await deliver("evt_expired_fail", "invoice.payment_failed", afterNext + 60)).toBe(200);
      expect(await queue()).toEqual([
        {
          invoiceId: "in_webhookexpiredperiod",
          userId: user,
          accountId: "acct_expected",
          paymentIntentId: "pi_sandbox123",
          usdCents: 999,
          reason: "billing_period_expired",
        },
      ]);
      // Conflicting provider ownership must not be accepted as a duplicate.
      provider = { ...provider, customer: "cus_different" };
      expect(await deliver("evt_expired_unowned", "invoice.paid", afterNext + 8 * 86400)).toBe(503);
      expect(await queue().then((rows) => rows.length)).toBe(1);
      // A completed invoice never turns into a new review when replayed later.
      setInvoice("in_webhooklatepayment", next, afterNext, paidLate);
      expect(await deliver("evt_late_pmt", "invoice.paid", paidLate)).toBe(200);
      expect(await queue().then((rows) => rows.length)).toBe(1);
      expect(billingSignals()).toEqual([
        {
          service: "endless-codex",
          "service.name": "endless-codex",
          environment: "test",
          event: BILLING_REVIEW_QUEUED_EVENT,
          level: "warn",
          severityNumber: 13,
          timestamp: expect.any(String),
        },
      ]);
      await Promise.all(waits);
      expect(messages).toHaveLength(1);
      const exported = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));
      const message = { body: messages[0], attempts: 1, ack: vi.fn(), retry: vi.fn() };
      await consumeOtlpBatch({ queue: DEV_OTLP_QUEUE_NAME, messages: [message] }, env, exported);
      expect(message.ack).toHaveBeenCalledOnce();
      expect(message.retry).not.toHaveBeenCalled();
      expect(exported).toHaveBeenCalledOnce();
      const [target, options] = exported.mock.calls[0];
      expect(target).toBe("https://otlp-gateway-test.grafana.net/otlp/v1/logs");
      const body = Buffer.from(options?.body as Uint8Array).toString();
      expect(body).toContain(BILLING_REVIEW_QUEUED_EVENT);
      for (const forbidden of [
        user,
        sub,
        "in_webhookexpiredperiod",
        "acct_expected",
        "pi_sandbox123",
      ])
        expect(body).not.toContain(forbidden);
      expect(await read()).toEqual(previous);
      expect(await balance()).toEqual(beforeLatePayment);
      expect(
        await db
          .prepare(
            "SELECT COUNT(*) AS total FROM stripe_sandbox_late_invoice_reactivations WHERE user_id=?",
          )
          .bind(user)
          .first("total"),
      ).toBe(1);
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
});
