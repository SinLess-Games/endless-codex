import { campaignRulesEngine } from "@/shared/rules-engine";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import type { RulesetPin } from "./engine";
type Roller = (sides: number) => number;
type Input = {
  caster: unknown;
  target: unknown;
  definition: unknown;
  sourceId: string;
  spellId: string;
  spellRevision: number;
  level: number;
  self: boolean;
};
type Result = {
  casterSheet: CharacterSheet;
  targetSheet: CharacterSheet;
  slotsUsed: number;
  healing: number;
  previousHp: number;
  remainingHp: number;
};
export interface SpellPlugin {
  pin: RulesetPin;
  cast(input: Input, roll: Roller): Result | null;
}
const effect = z.strictObject({
  kind: z.literal("heal-living"),
  count: z.number().int().min(1).max(20),
  sides: z.number().int().min(2).max(100),
  modifier: z.number().int().min(0).max(100),
  casterLevelCap: z.number().int().min(0).max(100),
});
export const classicSpells: SpellPlugin = {
  pin: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
  cast(input, roll) {
    const a = characterSheetSchema.safeParse(input.caster),
      t = characterSheetSchema.safeParse(input.target),
      d = d20EntitySchema.safeParse(input.definition);
    if (
      !a.success ||
      !t.success ||
      !d.success ||
      a.data.system !== CampaignSystem.Dnd35 ||
      t.data.system !== CampaignSystem.Dnd35 ||
      d.data.kind !== "spell" ||
      d.data.id !== input.spellId ||
      d.data.revision !== input.spellRevision ||
      d.data.data.level !== input.level ||
      d.data.metadata.visibility !== "catalog" ||
      d.data.ruleset.system !== this.pin.system ||
      d.data.ruleset.rulesetVersion !== this.pin.rulesetVersion ||
      d.data.ruleset.sheetVersion !== this.pin.sheetVersion
    )
      return null;
    const caster = a.data,
      target = t.data,
      sources = caster.details?.spellcasting,
      hp = target.details?.combat?.hitPoints;
    const e = effect.safeParse(d.data.extension?.["dnd35Cast"]);
    // Only reviewed immediate healing effects, not arbitrary catalog prose or executable expressions.
    if (
      !e.success ||
      !sources ||
      !hp ||
      hp.current === undefined ||
      hp.maximum === undefined ||
      hp.current <= 0 ||
      hp.current > hp.maximum ||
      (caster.details?.combat?.hitPoints?.current ?? 0) <= 0 ||
      caster.details?.conditions?.length ||
      target.details?.conditions?.length ||
      hp.nonlethal ||
      target.details?.identity?.creatureTypeId !== "humanoid" ||
      target.details?.combat?.spellResistance ||
      target.details?.combat?.immunities?.length ||
      target.details?.combat?.vulnerabilities?.length ||
      d.data.data.savingThrow !== "none" ||
      d.data.data.duration !== "instantaneous" ||
      d.data.data.castingTime !== "standard" ||
      d.data.data.range !== "touch" ||
      d.data.data.components?.length ||
      d.data.data.componentRequirements?.length ||
      d.data.data.effects?.length ||
      d.data.data.prerequisites?.length ||
      d.data.data.resolution ||
      d.data.data.casting ||
      d.data.data.targeting ||
      d.data.data.persistence ||
      d.data.data.spellLists?.length ||
      d.data.data.grants?.length
    )
      return null;
    const matching = sources.filter((s) => s.sourceId === input.sourceId);
    if (matching.length !== 1) return null;
    const source = matching[0];
    if (
      !source.castingMode ||
      !source.ability ||
      !source.casterLevel ||
      !source.slots ||
      !source.spells ||
      source.arcaneSpellFailurePercent ||
      source.specialization ||
      source.domains?.length ||
      source.prohibitedSchools?.includes(d.data.data.school ?? "") ||
      !d.data.data.traditions?.includes(source.tradition)
    )
      return null;
    const score = campaignRulesEngine
      .evaluate(this.pin, caster)
      ?.statistics.find((x) => x.key === "ability." + source.ability + ".effective")?.value;
    if (score === undefined || score < 10 + input.level) return null;
    const slots = source.slots.filter((s) => s.level === input.level),
      spells = source.spells.filter((s) => s.spellId === input.spellId && s.level === input.level);
    if (slots.length !== 1 || spells.length !== 1) return null;
    const slot = slots[0],
      spell = spells[0],
      used = slot.used ?? 0;
    if (
      slot.domain ||
      used >= (slot.base ?? 0) + (slot.bonus ?? 0) ||
      spell.domainId ||
      spell.metamagicFeatIds?.length
    )
      return null;
    if (
      source.castingMode === "prepared"
        ? (spell.expended ?? 0) >= (spell.prepared ?? 0)
        : !spell.known
    )
      return null;
    let amount = e.data.modifier + Math.min(source.casterLevel, e.data.casterLevelCap);
    for (let i = 0; i < e.data.count; i++) {
      const n = roll(e.data.sides);
      if (!Number.isInteger(n) || n < 1 || n > e.data.sides) return null;
      amount += n;
    }
    const remainingHp = Math.min(hp.maximum, hp.current + amount);
    const sourceNext = {
      ...source,
      slots: source.slots.map((s) => (s === slot ? { ...s, used: used + 1 } : s)),
      spells: source.spells.map((s) =>
        s === spell && source.castingMode === "prepared"
          ? { ...s, expended: (s.expended ?? 0) + 1 }
          : s,
      ),
    };
    const casterNext = {
      ...caster,
      details: {
        ...caster.details,
        spellcasting: sources.map((s) => (s === source ? sourceNext : s)),
      },
    };
    const heal = (sheet: typeof target) => ({
      ...sheet,
      details: {
        ...sheet.details,
        combat: { ...sheet.details?.combat, hitPoints: { ...hp, current: remainingHp } },
      },
    });
    const casterSheet = characterSheetSchema.safeParse(input.self ? heal(casterNext) : casterNext);
    const targetSheet = characterSheetSchema.safeParse(
      input.self ? casterSheet.data : heal(target),
    );
    if (!casterSheet.success || !targetSheet.success) return null;
    return {
      casterSheet: casterSheet.data,
      targetSheet: targetSheet.data,
      slotsUsed: used + 1,
      healing: remainingHp - hp.current,
      previousHp: hp.current,
      remainingHp,
    };
  },
};
export function createSpellEngine(plugins: readonly SpellPlugin[]) {
  return {
    cast(pin: RulesetPin, input: Input, roll: Roller): Result | null {
      const p = plugins.find(
        (p) =>
          p.pin.system === pin.system &&
          p.pin.rulesetVersion === pin.rulesetVersion &&
          p.pin.sheetVersion === pin.sheetVersion,
      );
      if (!p) return null;
      try {
        return p.cast(input, roll);
      } catch {
        return null;
      }
    },
  };
}
export const campaignSpellEngine = createSpellEngine([classicSpells]);
