import { describe, expect, it } from "vitest";
import { handleStripeWebhook } from "@/worker/routes/stripe-webhook";

const endpoint = "https://example.test/api/v1/billing/stripe/webhook";
const secret = "whsec_sandbox_test_secret";
const environment = { STRIPE_SANDBOX_WEBHOOK_SECRET: secret } as unknown as Env;

describe("Stripe webhook sandbox ingress", () => {
  it("is absent in production", async () => {
    const response = await handleStripeWebhook(
      new Request(endpoint, { method: "POST" }),
      environment,
      "production",
    );
    expect(response.status).toBe(404);
  });
  it("rejects unsigned events and missing secret", async () => {
    const request = () => new Request(endpoint, { method: "POST", body: "{}" });
    expect((await handleStripeWebhook(request(), environment, "development")).status).toBe(400);
    expect((await handleStripeWebhook(request(), {} as Env, "development")).status).toBe(503);
  });
  it("rejects oversized payloads", async () => {
    const request = new Request(endpoint, { method: "POST", body: "x".repeat(65537) });
    expect((await handleStripeWebhook(request, environment, "development")).status).toBe(413);
  });
});
