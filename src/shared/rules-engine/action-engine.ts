import type { RulesetPin, RulesEvaluation } from "./engine";
import { checkStatisticSchema } from "@/shared/schemas/gameplay-actions";
export type CheckOutcome = "success" | "failure" | "critical-success" | "critical-failure";
export interface CheckPlugin {
  readonly pin: RulesetPin;
  resolve(
    roll: number,
    modifier: number,
    difficulty: number,
    statistic: string,
  ): CheckOutcome | null;
}
const same = (a: RulesetPin, b: RulesetPin) =>
  a.system === b.system &&
  a.rulesetVersion === b.rulesetVersion &&
  a.sheetVersion === b.sheetVersion;
export const dnd35Check: CheckPlugin = {
  pin: { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 },
  resolve(roll, modifier, dc, stat) {
    // Natural 1/20 matter for saves, not ordinary ability or skill checks.
    if (stat.startsWith("save.")) {
      if (roll === 1) return "failure";
      if (roll === 20) return "success";
    }
    return roll + modifier >= dc ? "success" : "failure";
  },
};
export const pathfinderCheck: CheckPlugin = {
  pin: { system: "pathfinder-2e-remaster", rulesetVersion: 1, sheetVersion: 1 },
  resolve(roll, modifier, dc, stat) {
    // Only recorded ability modifiers are implemented, not Pathfinder proficiency.
    if (!stat.startsWith("ability.")) return null;
    let degree =
      roll + modifier >= dc + 10
        ? 3
        : roll + modifier >= dc
          ? 2
          : roll + modifier <= dc - 10
            ? 0
            : 1;
    if (roll === 20) degree = Math.min(3, degree + 1);
    if (roll === 1) degree = Math.max(0, degree - 1);
    return (["critical-failure", "failure", "success", "critical-success"] as const)[degree];
  },
};
export function createCheckEngine(plugins: readonly CheckPlugin[]) {
  return {
    resolve(evaluation: RulesEvaluation, statistic: string, difficulty: number, roll: number) {
      if (
        !checkStatisticSchema.safeParse(statistic).success ||
        !Number.isInteger(difficulty) ||
        difficulty < 0 ||
        difficulty > 1000 ||
        !Number.isInteger(roll) ||
        roll < 1 ||
        roll > 20
      )
        return null;
      const plugin = plugins.find((p) => same(p.pin, evaluation.ruleset));
      const entry = evaluation.statistics.find((s) => s.key === statistic);
      if (entry?.components.some((c) => c.key === "conditionCheckBlocked")) return null;
      const abilityPenalty = entry?.components.find((c) =>
        c.key.startsWith("abilityCheckPenalty:"),
      );
      const value =
        entry === undefined
          ? undefined
          : entry.value - (abilityPenalty ? Number(abilityPenalty.key.split(":")[1]) : 0);
      if (entry?.components.some((c) => c.key === "untrainedDcLimit10") && difficulty > 10)
        return null;
      if (!plugin || value === undefined || !Number.isSafeInteger(value)) return null;
      const outcome = plugin.resolve(roll, value, difficulty, statistic);
      return outcome ? { roll, modifier: value, total: roll + value, difficulty, outcome } : null;
    },
  };
}
export const campaignCheckEngine = createCheckEngine([dnd35Check, pathfinderCheck]);
