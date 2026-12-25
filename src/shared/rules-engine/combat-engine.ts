import { concentrationAfterDamage } from "@/shared/rules-engine/concentration";
import {
  characterSheetSchema,
  CampaignSystem,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { campaignRulesEngine } from "./index";
import type { RulesetPin } from "./engine";
type Roller = (sides: number) => number;
type Input = { attacker: unknown; target: unknown; attackId: string; attackIndex: number };
type Result = {
  attackRoll: number;
  attackBonus: number;
  armorClass: number;
  hit: boolean;
  confirmation: number | null;
  critical: boolean;
  damage: number;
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
      ad.combat.hitPoints.current <= 0
    )
      return null;
    // Explicitly refuse cases needing yet-unimplemented effect adjudication.
    if (
      !["melee", "natural", "touch"].includes(attack.mode) ||
      attack.ammunition !== undefined ||
      attack.damageType?.length !== 1 ||
      td.combat.damageReduction?.length ||
      td.combat.energyResistance?.length ||
      td.combat.immunities?.length ||
      td.combat.vulnerabilities?.length ||
      ad.conditions?.length ||
      ad.combat.concentration ||
      td.conditions?.some((c) => c.conditionId !== "dazed") ||
      hp.nonlethal
    )
      return null;
    const formula = diceExpression(attack.damage),
      bonus = attack.attackBonuses[input.attackIndex];
    if (
      !formula ||
      bonus === undefined ||
      !Number.isInteger(input.attackIndex) ||
      input.attackIndex < 0
    )
      return null;
    const evalTarget = campaignRulesEngine.evaluate(this.pin, target);
    const armorClass = evalTarget?.statistics.find(
      (x) => x.key === (attack.mode === "touch" ? "armorClass.touch" : "armorClass.normal"),
    )?.value;
    if (armorClass === undefined || !Number.isSafeInteger(armorClass)) return null;
    const checked = (sides: number) => {
      const v = roll(sides);
      if (!Number.isInteger(v) || v < 1 || v > sides) throw new Error("Invalid die");
      return v;
    };
    const hits = (n: number) => n === 20 || (n !== 1 && n + bonus >= armorClass);
    const attackRoll = checked(20),
      hit = hits(attackRoll);
    const threat = attack.criticalThreatMinimum ?? 20,
      mult = attack.criticalMultiplier ?? 2;
    if (mult > 4) return null;
    const confirmation = hit && attackRoll >= threat ? checked(20) : null;
    const critical = confirmation !== null && hits(confirmation);
    let damage = 0;
    if (hit) {
      for (let i = 0; i < (critical ? mult : 1); i++) {
        let sum = formula.modifier;
        for (let j = 0; j < formula.count; j++) sum += checked(formula.sides);
        damage += Math.max(1, sum);
      }
    }
    const temporaryAbsorbed = Math.min(hp.temporary ?? 0, damage),
      remainingTemporary = (hp.temporary ?? 0) - temporaryAbsorbed;
    const remainingHp = hp.current - (damage - temporaryAbsorbed);
    if (remainingHp < -99999) return null;
    const next = characterSheetSchema.safeParse({
      ...target,
      details: {
        ...td,
        combat: {
          ...td.combat,
          hitPoints: { ...hp, current: remainingHp, temporary: remainingTemporary },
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
