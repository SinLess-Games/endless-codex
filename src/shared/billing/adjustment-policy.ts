import { requiresDualApproval } from "@/shared/billing/accounting";
import type { billingPolicy } from "@/shared/constants/billing-policy";

export type AdjustmentCurrency = keyof typeof billingPolicy.adjustmentLimits;

export type AdjustmentDecision = {
  currency: AdjustmentCurrency;
  signedAmount: number;
  actorId: string;
  targetUserId: string;
  reason: string;
  dailyAbsolute: number;
  monthlyAbsolute: number;
  approverId?: string;
};

// This validates a proposed decision, not authorization or a database write.
// The persistent service must calculate totals and authenticate both staff
// members within the same atomic write that records the adjustment.
export function validateAdjustmentDecision(input: AdjustmentDecision): {
  requiresSecondApprover: boolean;
} {
  const { signedAmount, dailyAbsolute, monthlyAbsolute } = input;
  if (!Number.isSafeInteger(signedAmount) || signedAmount === 0)
    throw new RangeError("Adjustment must be a nonzero safe integer");
  if (
    !Number.isSafeInteger(dailyAbsolute) ||
    dailyAbsolute < 0 ||
    !Number.isSafeInteger(monthlyAbsolute) ||
    monthlyAbsolute < 0
  )
    throw new RangeError("Invalid adjustment totals");
  if (
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(input.actorId) ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(input.targetUserId) ||
    input.actorId === input.targetUserId
  )
    throw new RangeError("Invalid adjustment participants");
  if (input.reason.trim().length < 1 || input.reason.trim().length > 500)
    throw new RangeError("Adjustment reason required");
  const dual = requiresDualApproval(
    input.currency,
    Math.abs(signedAmount),
    dailyAbsolute,
    monthlyAbsolute,
  );
  if (
    input.approverId !== undefined &&
    (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(input.approverId) ||
      input.approverId === input.actorId ||
      input.approverId === input.targetUserId)
  )
    throw new RangeError("Second approver must be distinct");
  if (dual && !input.approverId) throw new RangeError("Second approval required");
  return { requiresSecondApprover: dual };
}
