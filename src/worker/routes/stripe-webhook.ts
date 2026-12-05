import { applyVerifiedSandboxPackDispute } from "@/worker/lib/billing/stripe-pack-dispute";
import { applyVerifiedSandboxPackRefund } from "@/worker/lib/billing/stripe-pack-refund";
import { verifySandboxSubscriptionInvoiceEvent } from "@/worker/lib/billing/stripe-subscription-invoice-event";
import { applySandboxInvoiceEntitlement } from "@/worker/database/stripe-invoice-entitlement";
import { bindVerifiedSandboxSubscriptionCheckout } from "@/worker/lib/billing/stripe-subscription-checkout";
import { retrieveVerifiedSandboxCheckout } from "@/worker/lib/billing/stripe-provider-verification";
import { fulfillVerifiedSandboxCheckout } from "@/worker/database/stripe-verified-fulfillment";
import { parseSandboxStripeEvent, stripeEventDigest } from "@/worker/lib/billing/stripe-event";
import { recordSandboxStripeEvent } from "@/worker/database/stripe-events";
import { verifyStripeSignature } from "@/worker/lib/billing/stripe-signature";

export const STRIPE_WEBHOOK_PATH = "/api/v1/billing/stripe/webhook";
const headers = { "Cache-Control": "no-store" };

/** Sandbox-only ingress. Never acknowledge events without durable processing. */
export async function handleStripeWebhook(
  request: Request,
  env: Env,
  environment: string,
  onReviewQueued?: () => void,
) {
  if (environment !== "development" && environment !== "test")
    return new Response(null, { status: 404, headers });
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { ...headers, Allow: "POST" } });
  const vars = env as unknown as Record<string, unknown>;
  const secret = vars.STRIPE_SANDBOX_WEBHOOK_SECRET;
  if (typeof secret !== "string" || !secret.startsWith("whsec_") || secret.length < 12)
    return new Response(null, { status: 503, headers });
  if (
    request.headers.get("Content-Length") &&
    Number(request.headers.get("Content-Length")) > 65536
  )
    return new Response(null, { status: 413, headers });
  const body = await request.text();
  if (new TextEncoder().encode(body).byteLength > 65536)
    return new Response(null, { status: 413, headers });
  if (!(await verifyStripeSignature(body, request.headers.get("Stripe-Signature"), secret)))
    return new Response(null, { status: 400, headers });
  const parsed = parseSandboxStripeEvent(body);
  if (!parsed.success) return new Response(null, { status: 400, headers });
  if (!env.DB) return new Response(null, { status: 503, headers });
  const event = parsed.data;
  try {
    await recordSandboxStripeEvent(env.DB, {
      eventId: event.id,
      eventType: event.type,
      objectId: event.data.object.id,
      digest: await stripeEventDigest(event),
      createdAt: event.created * 1000,
    });
  } catch {
    return new Response(null, { status: 503, headers });
  }
  const packRefund = ["refund.created", "refund.updated", "charge.refund.updated"].includes(
    event.type,
  );
  const packDispute = [
    "charge.dispute.created",
    "charge.dispute.updated",
    "charge.dispute.closed",
    "charge.dispute.funds_withdrawn",
    "charge.dispute.funds_reinstated",
  ].includes(event.type);
  // Subscription Checkout binds ownership; verified invoice events handle access.
  if (
    event.type !== "checkout.session.completed" &&
    event.type !== "invoice.paid" &&
    event.type !== "invoice.payment_failed" &&
    !packRefund &&
    !packDispute
  )
    return new Response(null, { status: 503, headers: { ...headers, "Retry-After": "60" } });
  const apiKey = vars.STRIPE_SANDBOX_SECRET_KEY;
  const expectedAccountId = vars.STRIPE_SANDBOX_ACCOUNT_ID;
  if (typeof apiKey !== "string" || typeof expectedAccountId !== "string")
    return new Response(null, { status: 503, headers });
  try {
    if (packDispute) {
      if (event.account !== undefined && event.account !== expectedAccountId)
        throw new Error("Stripe account mismatch");
      await applyVerifiedSandboxPackDispute({
        db: env.DB,
        apiKey,
        expectedAccountId,
        disputeId: event.data.object.id,
        signal: request.signal,
      });
      return new Response(null, { status: 200, headers });
    }
    if (packRefund) {
      if (event.account !== undefined && event.account !== expectedAccountId)
        throw new Error("Stripe account mismatch");
      await applyVerifiedSandboxPackRefund({
        db: env.DB,
        apiKey,
        expectedAccountId,
        refundId: event.data.object.id,
        signal: request.signal,
      });
      return new Response(null, { status: 200, headers });
    }
    if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
      const invoice = await verifySandboxSubscriptionInvoiceEvent({
        db: env.DB,
        apiKey,
        expectedAccountId,
        invoiceId: event.data.object.id,
        eventType: event.type,
      });
      const outcome = await applySandboxInvoiceEntitlement(
        env.DB,
        invoice,
        event.type,
        event.created * 1000,
      );
      if (outcome === "expired_invoice_review_queued") {
        try {
          onReviewQueued?.();
        } catch {
          /* The durable review still succeeds. */
        }
      }
      return new Response(null, { status: 200, headers });
    }
    if (event.data.object.mode === "subscription") {
      await bindVerifiedSandboxSubscriptionCheckout({
        db: env.DB,
        apiKey,
        expectedAccountId,
        sessionId: event.data.object.id,
        createdAt: event.created * 1000,
      });
    } else {
      const checkout = await retrieveVerifiedSandboxCheckout({
        apiKey,
        expectedAccountId,
        sessionId: event.data.object.id,
      });
      await fulfillVerifiedSandboxCheckout(env.DB, checkout, expectedAccountId, new Date());
    }
    return new Response(null, { status: 200, headers });
  } catch {
    // Stripe retries failures; never acknowledge an unverified payment.
    return new Response(null, { status: 503, headers: { ...headers, "Retry-After": "60" } });
  }
}
