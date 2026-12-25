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
  encounterId?: string;
  encounterRound?: number;
};
type Result = {
  casterSheet: CharacterSheet;
  targetSheet: CharacterSheet;
  slotsUsed: number;
  healing: number;
  previousHp: number;
  remainingHp: number;
  damage?: number;
  temporaryAbsorbed?: number;
  temporaryGranted?: number;
  attackRoll?: number;
  attackHit?: boolean;
  critical?: boolean;
  confirmationRoll?: number;
  resistanceRoll?: number;
  resisted?: boolean;
  save?: { roll: number; modifier: number; dc: number; success: boolean };
  appliedConditions?: string[];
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
      (!d.data.data.spellLists?.length && d.data.data.level !== input.level) ||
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
    const rules = d.data.data;
    const structured = rules.resolution;
    const legacy = !structured;
    // Reference-only imports never become executable merely by having stat-block data.
    if (d.data.extension?.["srd35Source"] && !structured) return null;
    // Reject mechanics not yet implemented. A DM confirms distance and willingness
    // in this first single-target slice; the server owns all dice and state changes.
    if (
      (legacy && !e.success) ||
      !sources ||
      !hp ||
      hp.current === undefined ||
      hp.maximum === undefined ||
      hp.current <= 0 ||
      hp.current > hp.maximum ||
      (caster.details?.combat?.hitPoints?.current ?? 0) <= 0 ||
      caster.details?.conditions?.length ||
      target.details?.conditions?.some((c) => c.conditionId !== "dazed") ||
      hp.nonlethal ||
      target.details?.identity?.creatureTypeId !== "humanoid" ||
      (legacy && (target.details?.combat?.spellResistance || target.details?.conditions?.length)) ||
      target.details?.combat?.immunities?.length ||
      target.details?.combat?.vulnerabilities?.length ||
      (legacy &&
        (rules.savingThrow !== "none" ||
          rules.duration !== "instantaneous" ||
          rules.castingTime !== "standard" ||
          rules.range !== "touch" ||
          rules.components?.length ||
          rules.componentRequirements?.length)) ||
      (!legacy &&
        (rules.components?.some((c) => !["verbal", "somatic"].includes(c)) ||
          rules.componentRequirements?.some((c) => !["verbal", "somatic"].includes(c.kind)))) ||
      d.data.data.effects?.length ||
      d.data.data.prerequisites?.length ||
      (legacy &&
        (rules.casting || rules.targeting || rules.persistence || rules.spellLists?.length)) ||
      d.data.data.grants?.length
    )
      return null;
    const matching = sources.filter((s) => s.sourceId === input.sourceId);
    if (matching.length !== 1) return null;
    const source = matching[0];
    if (
      rules.spellLists?.length &&
      !rules.spellLists.some(
        (x) =>
          x.source.kind === "class" && x.source.id === source.sourceId && x.level === input.level,
      )
    )
      return null;
    if (
      !legacy &&
      (!structured ||
        !rules.targeting ||
        !["self", "touch", "creature"].includes(rules.targeting.mode) ||
        (rules.targeting.mode === "self" && !input.self) ||
        rules.targeting.area ||
        (rules.targeting.maximumTargets ?? 1) !== 1 ||
        (rules.targeting.minimumTargets ?? 1) > 1 ||
        (rules.targeting.eligibleCreatureTypes?.length &&
          !rules.targeting.eligibleCreatureTypes.includes("humanoid")) ||
        (rules.targeting.willing === false && input.self) ||
        rules.casting?.costs?.length ||
        rules.casting?.concentration ||
        rules.casting?.ritual ||
        (rules.casting?.action ?? "standard") !== "standard" ||
        !rules.persistence ||
        !["instantaneous", "timed"].includes(rules.persistence.mode) ||
        rules.persistence.repeat ||
        (structured.attack !== undefined &&
          !["melee-touch", "ranged-touch"].includes(structured.attack)) ||
        structured.effects.length !== 1)
    )
      return null;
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
    let remainingHp = hp.current,
      remainingTemporary = hp.temporary ?? 0;
    let damage = 0,
      temporaryAbsorbed = 0,
      temporaryGranted = 0;
    let attackRoll: number | undefined, attackHit: boolean | undefined;
    let critical = false,
      confirmationRoll: number | undefined;
    let resistanceRoll: number | undefined, resisted: boolean | undefined;
    let save: Result["save"];
    let appliedConditions: string[] | undefined;
    let nextConditions = target.details?.conditions;
    const checked = (sides: number) => {
      const n = roll(sides);
      if (!Number.isInteger(n) || n < 1 || n > sides) throw Error("Invalid die");
      return n;
    };
    if (legacy) {
      if (!e.success) return null;
      let amount = e.data.modifier + Math.min(source.casterLevel, e.data.casterLevelCap);
      for (let i = 0; i < e.data.count; i++) amount += checked(e.data.sides);
      remainingHp = Math.min(hp.maximum, hp.current + amount);
    } else if (structured) {
      const mechanic = structured.effects[0];
      const timed = rules.persistence?.mode === "timed";
      // Only one typed effect and explicit supported saves. No ongoing damage,
      // summon, concentration, material costs or attack rolls in this slice.
      if (!["damage", "healing", "temporary-hit-points", "condition"].includes(mechanic.kind))
        return null;
      if (timed !== (mechanic.kind === "condition" || mechanic.kind === "temporary-hit-points"))
        return null;
      const duration =
        mechanic.kind === "condition" || mechanic.kind === "temporary-hit-points"
          ? (mechanic.duration ?? rules.persistence?.duration)
          : undefined;
      if (
        timed &&
        (!input.encounterId ||
          !input.encounterRound ||
          !duration ||
          duration.unit !== "round" ||
          duration.value < 1 ||
          duration.value > 1000)
      )
        return null;
      if (
        mechanic.kind === "condition" &&
        (mechanic.operation !== "apply" || mechanic.condition.id !== "dazed")
      )
        return null;
      if (
        mechanic.kind === "temporary-hit-points" &&
        (remainingTemporary > 0 || target.details?.combat?.temporarySpellHp)
      )
        return null;
      if (
        mechanic.kind === "damage" &&
        (!["acid", "cold", "electricity", "fire", "sonic", "force"].includes(mechanic.damageType) ||
          (target.details?.combat?.energyResistance?.some(
            (r) => r.typeId === mechanic.damageType,
          ) &&
            !["acid", "cold", "electricity", "fire", "sonic"].includes(mechanic.damageType)))
      )
        return null;
      let factor = 1;
      if (structured.attack) {
        const stats = campaignRulesEngine.evaluate(this.pin, caster)?.statistics;
        const bonus = stats?.find(
          (x) => x.key === "attack." + (structured.attack === "melee-touch" ? "melee" : "ranged"),
        )?.value;
        const ac = campaignRulesEngine
          .evaluate(this.pin, target)
          ?.statistics.find((x) => x.key === "armorClass.touch")?.value;
        if (bonus === undefined || ac === undefined) return null;
        attackRoll = checked(20);
        attackHit = attackRoll === 20 || (attackRoll !== 1 && attackRoll + bonus >= ac);
        if (!attackHit) factor = 0;
        if (attackHit && attackRoll === 20 && mechanic.kind === "damage") {
          confirmationRoll = checked(20);
          critical =
            confirmationRoll === 20 || (confirmationRoll !== 1 && confirmationRoll + bonus >= ac);
        }
      }
      if (
        factor > 0 &&
        structured.resistance === true &&
        (target.details?.combat?.spellResistance ?? 0) > 0
      ) {
        resistanceRoll = checked(20);
        resisted =
          resistanceRoll + source.casterLevel + (source.spellResistanceCheck ?? 0) <
          (target.details?.combat?.spellResistance ?? 0);
        if (resisted) factor = 0;
      }
      if (structured.save) {
        const spec = structured.save;
        const success = spec.outcomes.find((o) => o.degree === "success")?.result;
        const failure = spec.outcomes.find((o) => o.degree === "failure")?.result;
        if (
          !["save.fortitude", "save.reflex", "save.will"].includes(spec.statistic) ||
          !success ||
          !["half", "none"].includes(success) ||
          failure !== "full" ||
          spec.outcomes.length !== 2 ||
          (success === "half" && mechanic.kind !== "damage")
        )
          return null;
        const modifier = campaignRulesEngine
          .evaluate(this.pin, target)
          ?.statistics.find((x) => x.key === spec.statistic)?.value;
        if (modifier === undefined) return null;
        if (factor > 0) {
          const n = checked(20),
            dc = 10 + input.level + Math.floor((score - 10) / 2) + (source.spellSaveDcMisc ?? 0);
          const passed = n === 20 || (n !== 1 && n + modifier >= dc);
          save = { roll: n, modifier, dc, success: passed };
          if (passed) factor = success === "half" ? 0.5 : 0;
        }
      }
      if (
        mechanic.kind === "damage" ||
        mechanic.kind === "healing" ||
        mechanic.kind === "temporary-hit-points"
      ) {
        const magnitude = mechanic.amount;
        let amount = 0;
        if (magnitude.kind === "fixed") {
          if (magnitude.value > 10000) return null;
          amount = magnitude.value * (critical ? 2 : 1);
        } else {
          const scaling = magnitude.scaling;
          if (scaling && (scaling.basis !== "caster-level" || scaling.maximum === undefined))
            return null;
          const steps = scaling
            ? Math.min(scaling.maximum!, Math.floor(source.casterLevel / scaling.step))
            : 0;
          const count = magnitude.dice.count + steps * (scaling?.dicePerStep ?? 0);
          if (count > 100 || magnitude.dice.sides > 100) return null;
          amount =
            ((magnitude.dice.modifier ?? 0) + steps * (scaling?.modifierPerStep ?? 0)) *
            (critical ? 2 : 1);
          for (let i = 0; i < count * (critical ? 2 : 1) && factor > 0; i++)
            amount += checked(magnitude.dice.sides);
          amount = Math.max(0, amount);
        }
        amount = Math.floor(amount * factor);
        if (mechanic.kind === "damage") {
          const resistances =
            target.details?.combat?.energyResistance?.filter(
              (r) => r.typeId === mechanic.damageType,
            ) ?? [];
          if (resistances.length > 1) return null;
          damage = Math.max(0, amount - (resistances[0]?.amount ?? 0));
          temporaryAbsorbed = Math.min(remainingTemporary, damage);
          remainingTemporary -= temporaryAbsorbed;
          remainingHp -= damage - temporaryAbsorbed;
        } else if (mechanic.kind === "healing")
          remainingHp = Math.min(hp.maximum, hp.current + amount);
        else if (mechanic.kind === "temporary-hit-points") {
          temporaryGranted = amount;
          remainingTemporary += amount;
        }
      }
      if (
        mechanic.kind === "condition" &&
        factor > 0 &&
        !nextConditions?.some((c) => c.conditionId === mechanic.condition.id)
      ) {
        appliedConditions = [mechanic.condition.id];
        nextConditions = [
          ...(nextConditions ?? []),
          {
            conditionId: mechanic.condition.id,
            sourceId: input.spellId,
            roundsRemaining: duration!.value,
            spellEncounterId: input.encounterId,
            spellExpiresRound: input.encounterRound! + duration!.value,
          },
        ];
      }
    }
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
        ...(nextConditions ? { conditions: nextConditions } : {}),
        combat: {
          ...sheet.details?.combat,
          hitPoints: {
            ...hp,
            current: remainingHp,
            ...(!legacy ? { temporary: remainingTemporary } : {}),
          },
          ...(temporaryGranted > 0
            ? {
                temporarySpellHp: {
                  encounterId: input.encounterId!,
                  expiresRound:
                    input.encounterRound! +
                    (structured!.effects[0].kind === "temporary-hit-points"
                      ? (structured!.effects[0].duration ?? rules.persistence!.duration)!.value
                      : 0),
                },
              }
            : {}),
        },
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
      healing: Math.max(0, remainingHp - hp.current),
      ...(!legacy
        ? {
            damage,
            temporaryAbsorbed,
            temporaryGranted,
            ...(attackRoll !== undefined
              ? {
                  attackRoll,
                  attackHit,
                  critical,
                  ...(confirmationRoll !== undefined ? { confirmationRoll } : {}),
                }
              : {}),
            ...(resistanceRoll !== undefined ? { resistanceRoll, resisted } : {}),
            ...(save ? { save } : {}),
            ...(appliedConditions ? { appliedConditions } : {}),
          }
        : {}),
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
