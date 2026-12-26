import { describe, expect, it } from "vitest";
import { handleStripeCheckoutPreview } from "@/worker/routes/stripe-checkout-preview";

const endpoint = "http://localhost:8787/api/v1/billing/stripe/checkout-preview";
const env = {
  STRIPE_SANDBOX_CHECKOUT_PREVIEW_ENABLED: "true",
  AUTH_OAUTH_PREVIEW_ORIGIN: "http://localhost:8787",
  DB: {},
} as unknown as Env;

describe("Stripe checkout preview route admission", () => {
  it("is inaccessible in production", async () => {
    expect(
      (
        await handleStripeCheckoutPreview(
          new Request(endpoint, { method: "POST" }),
          env,
          "production",
        )
      ).status,
    ).toBe(404);
  });
  it("rejects cross-origin requests before creating a session", async () => {
    const request = new Request(endpoint, {
      method: "POST",
      headers: { Origin: "https://attacker.example", "Content-Type": "application/json" },
      body: '{"kind":"monthly","usdCents":999}',
    });
    expect((await handleStripeCheckoutPreview(request, env, "development")).status).toBe(403);
  });
  it("requires an authenticated session", async () => {
    const request = new Request(endpoint, {
      method: "POST",
      headers: { Origin: "http://localhost:8787", "Content-Type": "application/json" },
      body: '{"kind":"monthly","usdCents":999}',
    });
    expect((await handleStripeCheckoutPreview(request, env, "development")).status).toBe(401);
  });
});
