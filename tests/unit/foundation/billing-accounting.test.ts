import { describe, expect, it } from "vitest";
import {
  allocateRequest,
  dailyGrant,
  grantPeriods,
  meteredCredits,
  monthlyShardGrant,
  requestCreditCap,
  requiresDualApproval,
} from "@/shared/billing/accounting";
import { billingPolicy } from "@/shared/constants/billing-policy";
import {
  billingGrantPolicySchema,
  defaultBillingGrantPolicy,
} from "@/shared/schemas/billing-policy";

describe("phase 4.8 accounting defaults", () => {
  it("prices combined actual usage using exact integer arithmetic", () => {
    expect(meteredCredits(0)).toBe(0);
    expect(meteredCredits(10_000_000)).toBe(20);
    expect(meteredCredits(1)).toBe(1);
    expect(meteredCredits(500_000)).toBe(1);
    expect(meteredCredits(500_001)).toBe(2);
    expect(meteredCredits(10_000_000, 15_000)).toBe(15);
    expect(() => meteredCredits(-1)).toThrow(RangeError);
    expect(() => meteredCredits(1.5)).toThrow(RangeError);
    expect(() => meteredCredits(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)).toThrow(
      RangeError,
    );
  });

  it("separates base, recurring and lifetime benefits including grace", () => {
    expect(dailyGrant("free", false)).toEqual({ base: 200, accumulated: 0 });
    expect(dailyGrant("monthly", false)).toEqual({ base: 200, accumulated: 300 });
    expect(dailyGrant("annual", false)).toEqual({ base: 200, accumulated: 300 });
    expect(dailyGrant("lifetime", false)).toEqual({ base: 200, accumulated: 0 });
    expect(dailyGrant("monthly", true)).toEqual({ base: 200, accumulated: 0 });
    expect(monthlyShardGrant("free", false)).toBe(0);
    expect(monthlyShardGrant("lifetime", false)).toBe(100);
    expect(monthlyShardGrant("annual", true)).toBe(0);
    expect(billingPolicy.lifetimeCredits).toBe(100_000);
  });

  it("validates configurable grant policies before applying them", () => {
    const custom = {
      ...defaultBillingGrantPolicy,
      dailyBaseCredits: 250,
      dailyRecurringPremiumCredits: 350,
      monthlyPremiumShards: 125,
    };
    expect(dailyGrant("annual", false, custom)).toEqual({ base: 250, accumulated: 350 });
    expect(monthlyShardGrant("lifetime", false, custom)).toBe(125);
    expect(billingGrantPolicySchema.safeParse({ ...custom, dailyBaseCredits: -1 }).success).toBe(
      false,
    );
    expect(
      billingGrantPolicySchema.safeParse({ ...custom, usageMultiplierBasisPoints: 0 }).success,
    ).toBe(false);
    expect(
      billingGrantPolicySchema.safeParse({ ...custom, dailyBaseCredits: Number.MAX_SAFE_INTEGER })
        .success,
    ).toBe(false);
    expect(() => meteredCredits(10, 0)).toThrow(RangeError);
  });

  it("uses UTC grant periods across local date boundaries", () => {
    expect(grantPeriods(new Date("2026-12-31T18:00:00-07:00"))).toEqual({
      daily: "2027-01-01",
      monthly: "2027-01",
    });
  });

  it("caps requests and spends daily, then accumulated, then purchased", () => {
    expect(requestCreditCap(200)).toBe(40);
    expect(requestCreditCap(4)).toBe(0);
    const balances = { daily: 10, accumulated: 20, purchased: 170 };
    expect(allocateRequest(balances, 40)).toEqual({ daily: 10, accumulated: 20, purchased: 10 });
    expect(allocateRequest(balances, 41)).toBeNull();
    expect(allocateRequest({ daily: 10, accumulated: -30, purchased: 90 }, 20)).toEqual({
      daily: 10,
      accumulated: 0,
      purchased: 10,
    });
    expect(() => allocateRequest({ daily: NaN, accumulated: 0, purchased: 0 }, 1)).toThrow(
      RangeError,
    );
  });

  it("requires dual approval beyond any applicable limit", () => {
    expect(requiresDualApproval("aiCredits", 5000, 5000, 20_000)).toBe(false);
    expect(requiresDualApproval("aiCredits", 5001, 0, 0)).toBe(true);
    expect(requiresDualApproval("aiCredits", 1, 10_000, 10_000)).toBe(true);
    expect(requiresDualApproval("aiCredits", 1, 0, 25_000)).toBe(true);
    expect(requiresDualApproval("astralShards", 500, 500, 2000)).toBe(false);
    expect(requiresDualApproval("astralShards", 501, 0, 0)).toBe(true);
    expect(() => requiresDualApproval("aiCredits", -1, 0, 0)).toThrow(RangeError);
  });
});
