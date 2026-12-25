import { classicConditionState } from "./dnd35-conditions";
import { concentrationAfterDamage } from "@/shared/rules-engine/concentration";
import {
  characterSheetSchema,
  CampaignSystem,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { campaignRulesEngine } from "./index";
import type { RulesetPin } from "./engine";
type Roller = (sides: number) => number;
type Input = {
  attacker: unknown;
  target: unknown;
  attackId: string;
  attackIndex: number;
  distanceFeet?: number;
};
type Result = {
  attackRoll: number;
  attackBonus: number;
  armorClass: number;
  hit: boolean;
  confirmation: number | null;
  critical: boolean;
  damage: number;
  damageReduced?: number;
  nonlethalDamage?: number;
  remainingNonlethal?: number;
  temporaryAbsorbed: number;
  previousHp: number;
  remainingHp: number;
  remainingTemporary: number;
  targetSheet: CharacterSheet;
  concentrationCheck?: { roll: number; dc: number; success: boolean };
};
export interface CombatPlugin {
  pin: RulesetPin;
  attack(input: Input, roll: Roller): Result | null;
}
function diceExpression(text: string | undefined) {
  const m = /^(\d{1,2})d(\d{1,3})([+-]\d{1,4})?$/.exec(text ?? "");
  if (!m) return null;
  const count = Number(m[1]),
    sides = Number(m[2]),
    modifier = Number(m[3] ?? 0);
  return count >= 1 && count <= 20 && sides >= 2 && sides <= 100
    ? { count, sides, modifier }
    : null;
}
export const classicCombat: CombatPlugin = {
  pin: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
  attack(input, roll) {
    const a = characterSheetSchema.safeParse(input.attacker),
      t = characterSheetSchema.safeParse(input.target);
    if (
      !a.success ||
      !t.success ||
      a.data.system !== CampaignSystem.Dnd35 ||
      t.data.system !== CampaignSystem.Dnd35
    )
      return null;
    const attacker = a.data,
      target = t.data,
      ad = attacker.details,
      td = target.details;
    if (!ad || !td || !ad.combat || !td.combat) return null;
    const actorState = classicConditionState(attacker),
      targetState = classicConditionState(target);
    const attack = ad.combat.attacks?.find((x) => x.id === input.attackId),
      hp = td.combat.hitPoints;
    if (
      !attack ||
      !attack.attackBonuses ||
      !hp ||
      hp.current === undefined ||
      hp.maximum === undefined ||
      hp.current > hp.maximum ||
      hp.current <= -10 ||
      ad.combat.hitPoints?.current === undefined ||
      ad.combat.hitPoints.current <= 0 ||
      (ad.combat.hitPoints.nonlethal ?? 0) > ad.combat.hitPoints.current
    )
      return null;
    // Explicitly refuse cases needing yet-unimplemented effect adjudication.
    if (
      !["melee", "natural", "touch", "ranged"].includes(attack.mode) ||
      attack.ammunition !== undefined ||
      attack.damageType?.length !== 1 ||
      td.combat.damageReduction?.length ||
      td.combat.energyResistance?.length ||
      td.combat.immunities?.length ||
      td.combat.vulnerabilities?.length ||
      !actorState.canAttack ||
      actorState.manualCombat ||
      (actorState.prone && attack.mode === "ranged") ||
      ad.combat.concentration ||
      targetState.manualCombat ||
      targetState.unknown.length > 0
    )
      return null;
    const formula = diceExpression(attack.damage);
    const storedBonus = attack.attackBonuses[input.attackIndex];
    let rangePenalty = 0;
    if (attack.mode === "ranged") {
      const range = attack.rangeIncrementFeet,
        distance = input.distanceFeet;
      if (
        !range ||
        !distance ||
        !Number.isSafeInteger(distance) ||
        distance < 1 ||
        !attack.rangeKind ||
        distance > range * (attack.rangeKind === "thrown" ? 5 : 10)
      )
        return null;
      rangePenalty = -2 * (Math.ceil(distance / range) - 1);
    } else if (input.distanceFeet !== undefined) return null;
    const ability = attack.mode === "ranged" ? "dex" : "str";
    const oldScore = Math.max(
      0,
      attacker.abilityScores[ability] +
        (ad.abilities?.inherent?.[ability] ?? 0) +
        (ad.abilities?.temporary?.[ability] ?? 0) -
        (ad.abilities?.damage?.[ability] ?? 0) -
        (ad.abilities?.drain?.[ability] ?? 0),
    );
    const diff =
      Math.floor((actorState.effectiveAbility(ability, oldScore) - 10) / 2) -
      Math.floor((oldScore - 10) / 2);
    const bonus =
      storedBonus === undefined
        ? undefined
        : storedBonus +
          rangePenalty +
          actorState.attackPenalty +
          diff +
          (actorState.prone ? -4 : 0);
    if (
      !formula ||
      bonus === undefined ||
      !Number.isInteger(input.attackIndex) ||
      input.attackIndex < 0
    )
      return null;
    const evalTarget = campaignRulesEngine.evaluate(this.pin, target);
    const baseAc = evalTarget?.statistics.find(
      (x) => x.key === (attack.mode === "touch" ? "armorClass.touch" : "armorClass.normal"),
    )?.value;
    if (baseAc === undefined || !Number.isSafeInteger(baseAc)) return null;
    const armorClass =
      baseAc +
      (targetState.prone
        ? attack.mode === "ranged"
          ? 4
          : -4
        : targetState.helpless && attack.mode !== "ranged"
          ? -4
          : 0);
    const checked = (sides: number) => {
      const v = roll(sides);
      if (!Number.isInteger(v) || v < 1 || v > sides) throw new Error("Invalid die");
      return v;
    };
    const hits = (n: number) => n === 20 || (n !== 1 && n + bonus >= armorClass);
    const attackRoll = checked(20),
      hit =
        hits(attackRoll) && (actorState.concealment === 0 || checked(100) > actorState.concealment);
    const threat = attack.criticalThreatMinimum ?? 20,
      mult = attack.criticalMultiplier ?? 2;
    if (mult > 4) return null;
    const confirmation = hit && attackRoll >= threat ? checked(20) : null;
    const critical = confirmation !== null && hits(confirmation);
    let damage = 0;
    if (hit) {
      for (let i = 0; i < (critical ? mult : 1); i++) {
        let sum = formula.modifier + actorState.damagePenalty;
        for (let j = 0; j < formula.count; j++) sum += checked(formula.sides);
        damage += Math.max(1, sum);
      }
    }
    // Only typed, reviewed physical DR; legacy free text remains unsupported.
    const reductions = td.combat.physicalDamageReduction ?? [];
    const tags = new Set([
      ...(attack.damageBypassTags ?? []),
      ...(attack.damageType ?? []),
      ...((attack.enhancement ?? 0) >= 1 ? ["magic"] : []),
      ...((attack.enhancement ?? 0) >= 6 ? ["epic"] : []),
    ]);
    const physical = ["bludgeoning", "piercing", "slashing"].includes(attack.damageType?.[0] ?? "");
    const reduction =
      physical && attack.mode !== "touch"
        ? Math.max(
            0,
            ...reductions.map((r) => {
              const bypass =
                r.bypass.length > 0 &&
                (r.match === "all"
                  ? r.bypass.every((t) => tags.has(t))
                  : r.bypass.some((t) => tags.has(t)));
              return bypass ? 0 : r.amount;
            }),
          )
        : 0;
    const damageReduced = Math.min(damage, reduction);
    damage -= damageReduced;
    const nonlethal = attack.nonlethal ? damage : 0;
    const lethal = attack.nonlethal ? 0 : damage;
    const temporaryAbsorbed = Math.min(hp.temporary ?? 0, lethal),
      remainingTemporary = (hp.temporary ?? 0) - temporaryAbsorbed;
    const remainingHp = hp.current - (lethal - temporaryAbsorbed);
    const remainingNonlethal = (hp.nonlethal ?? 0) + nonlethal;
    if (remainingHp < -99999) return null;
    const next = characterSheetSchema.safeParse({
      ...target,
      details: {
        ...td,
        combat: {
          ...td.combat,
          hitPoints: {
            ...hp,
            current: remainingHp,
            ...(hp.stable !== undefined && (remainingHp < hp.current || remainingHp >= 0)
              ? { stable: undefined }
              : {}),
            temporary: remainingTemporary,
            ...(attack.nonlethal ? { nonlethal: remainingNonlethal } : {}),
          },
        },
      },
    });
    if (!next.success) return null;
    const concentration = concentrationAfterDamage(next.data, damage, roll);
    if (!concentration) return null;
    return {
      attackRoll,
      attackBonus: bonus,
      armorClass,
      hit,
      confirmation,
      critical,
      damage,
      ...(reductions.length ? { damageReduced } : {}),
      ...(attack.nonlethal ? { nonlethalDamage: nonlethal, remainingNonlethal } : {}),
      temporaryAbsorbed,
      previousHp: hp.current,
      remainingHp,
      remainingTemporary:
        concentration.sheet.system === CampaignSystem.Dnd35
          ? (concentration.sheet.details?.combat?.hitPoints?.temporary ?? remainingTemporary)
          : remainingTemporary,
      targetSheet: hit ? concentration.sheet : target,
      ...(concentration.check ? { concentrationCheck: concentration.check } : {}),
    };
  },
};
export function createCombatEngine(plugins: readonly CombatPlugin[]) {
  return {
    attack(pin: RulesetPin, input: Input, roll: Roller): Result | null {
      const plugin = plugins.find(
        (p) =>
          p.pin.system === pin.system &&
          p.pin.rulesetVersion === pin.rulesetVersion &&
          p.pin.sheetVersion === pin.sheetVersion,
      );
      if (!plugin) return null;
      try {
        return plugin.attack(input, roll);
      } catch {
        return null;
      }
    },
  };
}
export const campaignCombatEngine = createCombatEngine([classicCombat]);
