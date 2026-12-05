import { describe, expect, it } from "vitest";
import {
  entitlementAccess,
  paymentFailed,
  planRecovery,
} from "@/shared/billing/subscription-lifecycle";

const end = Date.parse("2026-12-30T12:00:00Z");
const day = 86_400_000;
const paid = { plan: "monthly" as const, paidUntil: end, graceUntil: null };

describe("subscription lifecycle planning", () => {
  it("keeps premium through grace but expires at its exact end", () => {
    const failed = paymentFailed(paid, end);
    expect(entitlementAccess(failed, end - 1)).toMatchObject({ premium: true, inGrace: false });
    expect(entitlementAccess(failed, end)).toMatchObject({ premium: true, inGrace: true });
    expect(entitlementAccess(failed, end + 7 * day)).toEqual({
      plan: "free",
      premium: false,
      inGrace: false,
    });
    expect(paymentFailed(failed, end)).toEqual(failed);
  });

  it("plans only suspended UTC grant boundaries across months", () => {
    const recovered = planRecovery(paymentFailed(paid, end), end + 3 * day, end + 30 * day);
    expect(recovered.dailyPeriods).toEqual(["2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(recovered.monthlyPeriods).toEqual(["2027-01"]);
    expect(recovered.entitlement.graceUntil).toBeNull();
  });

  it("rejects stale failures, expired recovery and invalid period data", () => {
    expect(() => paymentFailed(paid, end - day)).toThrow();
    expect(() => planRecovery(paymentFailed(paid, end), end + 7 * day, end + 30 * day)).toThrow();
    expect(() => entitlementAccess({ ...paid, graceUntil: end + day }, end)).toThrow();
    expect(() => entitlementAccess({ ...paid, paidUntil: null }, end)).toThrow();
  });

  it("preserves paid access before expiry and suspends premium after cancellation at period end", () => {
    expect(entitlementAccess(paid, end - 1)).toEqual({
      plan: "monthly",
      premium: true,
      inGrace: false,
    });
    expect(entitlementAccess(paid, end)).toEqual({ plan: "free", premium: false, inGrace: false });
    expect(
      entitlementAccess({ plan: "annual", paidUntil: end, graceUntil: null }, end + day),
    ).toEqual({ plan: "free", premium: false, inGrace: false });
  });

  it("handles a successful renewal and a recovered grace period", () => {
    const renewed = { plan: "monthly" as const, paidUntil: end + 30 * day, graceUntil: null };
    expect(entitlementAccess(renewed, end + 1)).toMatchObject({ premium: true, inGrace: false });
    const recovered = planRecovery(paymentFailed(paid, end), end + 2 * day, end + 30 * day);
    expect(entitlementAccess(recovered.entitlement, end + 2 * day)).toMatchObject({
      premium: true,
      inGrace: false,
    });
    expect(recovered.dailyPeriods).toEqual(["2026-12-31", "2027-01-01"]);
  });

  it("suspends premium exactly seven days after failed payment", () => {
    const failed = paymentFailed(paid, end);
    expect(entitlementAccess(failed, end + 7 * day - 1)).toMatchObject({
      premium: true,
      inGrace: true,
    });
    expect(entitlementAccess(failed, end + 7 * day)).toMatchObject({
      premium: false,
      inGrace: false,
    });
    expect(() => planRecovery(failed, end + 7 * day, end + 30 * day)).toThrow();
  });

  it("never treats lifetime as a recurring subscription", () => {
    const lifetime = { plan: "lifetime" as const, paidUntil: null, graceUntil: null };
    expect(entitlementAccess(lifetime, end)).toMatchObject({ premium: true, inGrace: false });
    expect(() => paymentFailed(lifetime, end)).toThrow();
  });
});
