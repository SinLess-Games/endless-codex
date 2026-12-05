import { z } from "zod";
import { billingPolicy } from "@/shared/constants/billing-policy";

const nonnegative = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positive = nonnegative.min(1);

// Configuration values are validated here; permission, versioning and durable
// audit checks are required separately before a server accepts changes.
export const billingGrantPolicySchema = z
  .strictObject({
    dailyBaseCredits: nonnegative,
    dailyRecurringPremiumCredits: nonnegative,
    monthlyPremiumShards: nonnegative,
    usageMultiplierBasisPoints: positive,
  })
  .refine(
    (value) => Number.isSafeInteger(value.dailyBaseCredits + value.dailyRecurringPremiumCredits),
    { message: "Combined daily grant exceeds the safe integer range" },
  );

export type BillingGrantPolicy = z.infer<typeof billingGrantPolicySchema>;

export const defaultBillingGrantPolicy: Readonly<BillingGrantPolicy> = Object.freeze(
  billingGrantPolicySchema.parse({
    dailyBaseCredits: billingPolicy.dailyBaseCredits,
    dailyRecurringPremiumCredits: billingPolicy.dailyRecurringPremiumCredits,
    monthlyPremiumShards: billingPolicy.monthlyPremiumShards,
    usageMultiplierBasisPoints: billingPolicy.usageMultiplierBasisPoints,
  }),
);
