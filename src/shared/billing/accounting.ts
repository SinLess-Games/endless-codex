import { billingPolicy, type BillingPlan } from "@/shared/constants/billing-policy";
import {
  billingGrantPolicySchema,
  defaultBillingGrantPolicy,
  type BillingGrantPolicy,
} from "@/shared/schemas/billing-policy";

function nonnegativeInteger(value: number): bigint {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError("Invalid accounting amount");
  return BigInt(value);
}

function safeNumber(value: bigint): number {
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("Accounting amount overflow");
  return Number(value);
}

// Provider cost is expressed in integer USD nanodollars. Round the final
// combined request charge upward once, not each token or provider component.
// The caller must supply the trusted provider rate and authoritative policy.
export function meteredCredits(
  costUsdNanos: number,
  multiplierBasisPoints: number = billingPolicy.usageMultiplierBasisPoints,
): number {
  if (multiplierBasisPoints <= 0) throw new RangeError("Invalid usage multiplier");
  const numerator =
    nonnegativeInteger(costUsdNanos) *
    nonnegativeInteger(multiplierBasisPoints) *
    BigInt(billingPolicy.creditsPerUsd);
  const denominator = 1_000_000_000n * 10_000n;
  return safeNumber((numerator + denominator - 1n) / denominator);
}

export function dailyGrant(
  plan: BillingPlan,
  inPaymentGrace: boolean,
  configuration: Readonly<BillingGrantPolicy> = defaultBillingGrantPolicy,
) {
  const policy = billingGrantPolicySchema.parse(configuration);
  return {
    base: policy.dailyBaseCredits,
    accumulated:
      !inPaymentGrace && (plan === "monthly" || plan === "annual")
        ? policy.dailyRecurringPremiumCredits
        : 0,
  };
}

export function monthlyShardGrant(
  plan: BillingPlan,
  inPaymentGrace: boolean,
  configuration: Readonly<BillingGrantPolicy> = defaultBillingGrantPolicy,
): number {
  const policy = billingGrantPolicySchema.parse(configuration);
  return plan !== "free" && !inPaymentGrace ? policy.monthlyPremiumShards : 0;
}

// Period identifiers only; the persistent grant service must enforce uniqueness.
export function grantPeriods(now: Date) {
  const iso = now.toISOString();
  return { daily: iso.slice(0, 10), monthly: iso.slice(0, 7) };
}

export function requestCreditCap(spendableCredits: number): number {
  return safeNumber(
    (nonnegativeInteger(spendableCredits) * BigInt(billingPolicy.requestBalancePercent)) / 100n,
  );
}

export type CreditBalances = { daily: number; accumulated: number; purchased: number };

// Pure allocation proposal, never a reservation or a ledger mutation.
// Negative buckets are not spendable. The persistent service must atomically
// recheck balances, restrictions, and the request cap before executing AI.
export function allocateRequest(
  balances: CreditBalances,
  requested: number,
): CreditBalances | null {
  const amount = nonnegativeInteger(requested);
  const available = (["daily", "accumulated", "purchased"] as const).map((key) => {
    const value = balances[key];
    if (!Number.isSafeInteger(value)) throw new RangeError("Invalid credit balance");
    return BigInt(Math.max(0, value));
  });
  const total = safeNumber(available.reduce((sum, value) => sum + value, 0n));
  if (amount > BigInt(requestCreditCap(total))) return null;
  const daily = amount < available[0] ? amount : available[0];
  const remainder = amount - daily;
  const accumulated = remainder < available[1] ? remainder : available[1];
  return {
    daily: Number(daily),
    accumulated: Number(accumulated),
    purchased: Number(remainder - accumulated),
  };
}

export function requiresDualApproval(
  currency: keyof typeof billingPolicy.adjustmentLimits,
  absoluteAmount: number,
  priorDailyAbsolute: number,
  priorMonthlyAbsolute: number,
): boolean {
  const limits = billingPolicy.adjustmentLimits[currency];
  const amount = nonnegativeInteger(absoluteAmount);
  const daily = nonnegativeInteger(priorDailyAbsolute);
  const monthly = nonnegativeInteger(priorMonthlyAbsolute);
  return (
    amount > BigInt(limits.single) ||
    daily + amount > BigInt(limits.daily) ||
    monthly + amount > BigInt(limits.monthly)
  );
}
