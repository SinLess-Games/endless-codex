import { billingPolicy, type BillingPlan } from "@/shared/constants/billing-policy";

export type Entitlement = {
  plan: BillingPlan;
  paidUntil: number | null;
  graceUntil: number | null;
};

const dayMs = 86_400_000;

function validTime(value: number): number {
  if (!Number.isSafeInteger(value) || value <= 0 || value > 8_640_000_000_000_000)
    throw new RangeError("Invalid entitlement time");
  return value;
}

export function validateEntitlement(value: Entitlement): void {
  if (value.plan === "free" || value.plan === "lifetime") {
    if (value.paidUntil !== null || value.graceUntil !== null)
      throw new RangeError("Non-recurring entitlement has a renewal period");
    return;
  }
  if (value.plan !== "monthly" && value.plan !== "annual")
    throw new RangeError("Unknown billing plan");
  if (value.paidUntil === null) throw new RangeError("Missing paid period");
  validTime(value.paidUntil);
  if (
    value.graceUntil !== null &&
    validTime(value.graceUntil) !== value.paidUntil + billingPolicy.graceDays * dayMs
  )
    throw new RangeError("Invalid grace period");
}

export function entitlementAccess(value: Entitlement, now: number) {
  validateEntitlement(value);
  validTime(now);
  if (value.plan === "lifetime") return { plan: value.plan, premium: true, inGrace: false };
  if (value.plan !== "free" && value.paidUntil !== null) {
    if (now < value.paidUntil) return { plan: value.plan, premium: true, inGrace: false };
    if (value.graceUntil !== null && now < value.graceUntil)
      return { plan: value.plan, premium: true, inGrace: true };
  }
  return { plan: "free" as const, premium: false, inGrace: false };
}

// Trusted provider-event planning only. Replays must be deduplicated by the
// eventual persistence layer; neither these functions nor client data grants access.
export function paymentFailed(value: Entitlement, failedPeriodEnd: number): Entitlement {
  validateEntitlement(value);
  validTime(failedPeriodEnd);
  if (value.plan === "free" || value.plan === "lifetime" || value.paidUntil !== failedPeriodEnd)
    throw new Error("Failure does not match current recurring period");
  return { ...value, graceUntil: validTime(failedPeriodEnd + billingPolicy.graceDays * dayMs) };
}

export function planRecovery(value: Entitlement, recoveredAt: number, newPaidUntil: number) {
  validateEntitlement(value);
  validTime(recoveredAt);
  validTime(newPaidUntil);
  if (
    value.plan === "free" ||
    value.plan === "lifetime" ||
    value.paidUntil === null ||
    value.graceUntil === null ||
    recoveredAt < value.paidUntil ||
    recoveredAt >= value.graceUntil ||
    newPaidUntil <= recoveredAt
  )
    throw new Error("Payment is not an eligible grace recovery");

  // Scheduled grants occur at UTC midnight. Recover only boundaries inside
  // the suspended interval, including the failed renewal boundary if midnight.
  const dailyPeriods: string[] = [];
  const monthlyPeriods: string[] = [];
  for (let time = Math.ceil(value.paidUntil / dayMs) * dayMs; time <= recoveredAt; time += dayMs) {
    const day = new Date(time).toISOString().slice(0, 10);
    dailyPeriods.push(day);
    if (day.endsWith("-01")) monthlyPeriods.push(day.slice(0, 7));
  }
  return {
    entitlement: {
      plan: value.plan,
      paidUntil: newPaidUntil,
      graceUntil: null,
    } satisfies Entitlement,
    dailyPeriods,
    monthlyPeriods,
  };
}
