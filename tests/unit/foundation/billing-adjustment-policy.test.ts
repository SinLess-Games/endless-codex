import { describe, expect, it } from "vitest";
import {
  validateAdjustmentDecision,
  type AdjustmentDecision,
} from "@/shared/billing/adjustment-policy";

const base: AdjustmentDecision = {
  currency: "aiCredits",
  signedAmount: 5000,
  actorId: "finance1",
  targetUserId: "player1",
  reason: "Correct documented grant",
  dailyAbsolute: 5000,
  monthlyAbsolute: 20000,
};

describe("billing adjustment approval policy", () => {
  it("permits exact limits and both positive and negative adjustments", () => {
    expect(validateAdjustmentDecision(base).requiresSecondApprover).toBe(false);
    expect(
      validateAdjustmentDecision({ ...base, signedAmount: -5000 }).requiresSecondApprover,
    ).toBe(false);
  });
  it("requires distinct approval above single, daily or monthly caps", () => {
    for (const change of [
      { signedAmount: 5001 },
      { dailyAbsolute: 10000, signedAmount: 1 },
      { monthlyAbsolute: 25000, signedAmount: 1 },
    ]) {
      expect(() => validateAdjustmentDecision({ ...base, ...change })).toThrow(
        "Second approval required",
      );
      expect(
        validateAdjustmentDecision({ ...base, ...change, approverId: "owner2" })
          .requiresSecondApprover,
      ).toBe(true);
    }
  });
  it("enforces shard limits independently", () => {
    expect(
      validateAdjustmentDecision({
        ...base,
        currency: "astralShards",
        signedAmount: 500,
        dailyAbsolute: 500,
        monthlyAbsolute: 2000,
      }).requiresSecondApprover,
    ).toBe(false);
    expect(() =>
      validateAdjustmentDecision({ ...base, currency: "astralShards", signedAmount: 501 }),
    ).toThrow("Second approval required");
  });
  it("rejects self-approval, self-adjustment, blank reasons and invalid numbers", () => {
    for (const change of [
      { approverId: "finance1" },
      { targetUserId: "finance1" },
      { reason: "  " },
      { signedAmount: 0 },
      { signedAmount: 1.5 },
      { dailyAbsolute: -1 },
      { monthlyAbsolute: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      expect(() => validateAdjustmentDecision({ ...base, ...change })).toThrow();
    }
  });
});
