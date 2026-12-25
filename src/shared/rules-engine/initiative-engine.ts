import { campaignRulesEngine } from "@/shared/rules-engine";
import type { RulesetPin } from "./engine";
import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import type { z } from "zod";
import { initiativeEntrySchema } from "@/shared/schemas/combat-encounter";
type Candidate = { characterId: string; sheetRevision: number; sheet: unknown };
type Entry = z.infer<typeof initiativeEntrySchema>;
type Roller = (sides: number) => number;
export interface InitiativePlugin {
  pin: RulesetPin;
  order(candidates: readonly Candidate[], roll: Roller): Entry[] | null;
}
const checkedRoll = (roll: Roller) => {
  const n = roll(20);
  if (!Number.isInteger(n) || n < 1 || n > 20) throw new Error("Invalid initiative die");
  return n;
};
export const classicInitiative: InitiativePlugin = {
  pin: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
  order(candidates, roll) {
    const entries: Entry[] = [];
    for (const candidate of candidates) {
      const parsed = characterSheetSchema.safeParse(candidate.sheet);
      if (
        !parsed.success ||
        parsed.data.system !== CampaignSystem.Dnd35 ||
        parsed.data.details?.conditions?.length ||
        (parsed.data.details?.combat?.hitPoints?.current ?? 0) <= 0
      )
        return null;
      const stats = campaignRulesEngine.evaluate(this.pin, parsed.data)?.statistics;
      const modifier =
        stats?.find((x) => x.key === "initiative")?.value ??
        stats?.find((x) => x.key === "ability.dex.modifier")?.value;
      if (modifier === undefined || !Number.isSafeInteger(modifier)) return null;
      const n = checkedRoll(roll);
      entries.push({
        characterId: candidate.characterId,
        sheetRevision: candidate.sheetRevision,
        roll: n,
        modifier,
        total: n + modifier,
      });
    }
    entries.sort((a, b) => b.total - a.total || b.modifier - a.modifier);
    // Equal total and modifier: roll off the tied group, with bounded retries.
    for (let i = 0; i < entries.length;) {
      let j = i + 1;
      while (
        j < entries.length &&
        entries[j].total === entries[i].total &&
        entries[j].modifier === entries[i].modifier
      )
        j++;
      if (j - i > 1) {
        let tied = entries.slice(i, j).map((entry) => ({ entry, rolls: [] as number[] }));
        for (let attempt = 0; attempt < 20; attempt++) {
          tied = tied.map((x) => ({ ...x, rolls: [...x.rolls, checkedRoll(roll)] }));
          const keys = tied.map((x) => x.rolls.join(","));
          if (new Set(keys).size === tied.length) break;
        }
        if (new Set(tied.map((x) => x.rolls.join(","))).size !== tied.length) return null;
        tied.sort((a, b) => {
          for (let k = 0; k < a.rolls.length; k++)
            if (a.rolls[k] !== b.rolls[k]) return b.rolls[k] - a.rolls[k];
          return 0;
        });
        entries.splice(i, j - i, ...tied.map((x) => x.entry));
      }
      i = j;
    }
    return entries;
  },
};
export function createInitiativeEngine(plugins: readonly InitiativePlugin[]) {
  return {
    order(pin: RulesetPin, candidates: readonly Candidate[], roll: Roller): Entry[] | null {
      if (
        candidates.length < 2 ||
        candidates.length > 20 ||
        new Set(candidates.map((x) => x.characterId)).size !== candidates.length
      )
        return null;
      const plugin = plugins.find(
        (p) =>
          p.pin.system === pin.system &&
          p.pin.rulesetVersion === pin.rulesetVersion &&
          p.pin.sheetVersion === pin.sheetVersion,
      );
      if (!plugin) return null;
      try {
        const order = plugin.order(candidates, roll);
        if (
          !order ||
          order.length !== candidates.length ||
          new Set(order.map((x) => x.characterId)).size !== candidates.length ||
          !order.every(
            (x) =>
              initiativeEntrySchema.safeParse(x).success &&
              x.total === x.roll + x.modifier &&
              candidates.some(
                (c) => c.characterId === x.characterId && c.sheetRevision === x.sheetRevision,
              ),
          )
        )
          return null;
        return order;
      } catch {
        return null;
      }
    },
  };
}
export const campaignInitiativeEngine = createInitiativeEngine([classicInitiative]);
