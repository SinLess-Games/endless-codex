import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { classicFeatBonuses } from "./dnd35-feats";
import { statistic, type RulesetPlugin, type RuleStatistic } from "./engine";

const abilities = ["str", "dex", "con", "int", "wis", "cha"] as const;
type Ability = (typeof abilities)[number];
const sizeModifiers = {
  fine: 8,
  diminutive: 4,
  tiny: 2,
  small: 1,
  medium: 0,
  large: -1,
  huge: -2,
  gargantuan: -4,
  colossal: -8,
} as const;
export const dnd35Rules: RulesetPlugin = {
  pin: { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
  evaluate(raw) {
    const parsed = characterSheetSchema.safeParse(raw);
    if (!parsed.success || parsed.data.system !== CampaignSystem.Dnd35) return null;
    const sheet = parsed.data;
    const d = sheet.details;
    const statistics: RuleStatistic[] = [];
    const modifiers = {} as Record<Ability, number>;
    const limitations = [
      "Recorded modifiers are used as supplied. Derived feat bonuses require explicit opt-in; unreviewed prerequisites, class progressions, conditional effects and general stacking are not adjudicated.",
    ];
    for (const a of abilities) {
      const score = Math.max(
        0,
        sheet.abilityScores[a] +
          (d?.abilities?.inherent?.[a] ?? 0) +
          (d?.abilities?.temporary?.[a] ?? 0) -
          (d?.abilities?.damage?.[a] ?? 0) -
          (d?.abilities?.drain?.[a] ?? 0),
      );
      modifiers[a] = Math.floor((score - 10) / 2);
      statistics.push(
        statistic("ability." + a + ".effective", { score }),
        statistic("ability." + a + ".modifier", { modifier: modifiers[a] }),
      );
    }
    const c = d?.combat;
    const ac = c?.armorClass;
    if (ac) {
      // Explicit Dexterity component lets a recorded armor cap/condition be
      // represented without assuming a complete equipment catalog.
      const dex = ac.dexterity ?? modifiers.dex;
      const size = ac.size ?? sizeModifiers[d?.identity?.size ?? "medium"];
      const shared = {
        base: 10,
        size,
        deflection: ac.deflection ?? 0,
        miscellaneous: ac.miscellaneous ?? 0,
        temporary: ac.temporary ?? 0,
      };
      const armor = { armor: ac.armor ?? 0, shield: ac.shield ?? 0, natural: ac.natural ?? 0 };
      statistics.push(
        statistic("armorClass.normal", {
          ...shared,
          ...armor,
          dexterity: dex,
          dodge: ac.dodge ?? 0,
        }),
      );
      statistics.push(
        statistic(
          "armorClass.touch",
          ac.touchOverride === undefined
            ? { ...shared, dexterity: dex, dodge: ac.dodge ?? 0 }
            : { recordedOverride: ac.touchOverride },
        ),
      );
      statistics.push(
        statistic(
          "armorClass.flatFooted",
          ac.flatFootedOverride === undefined
            ? { ...shared, ...armor, dexterity: Math.min(0, dex) }
            : { recordedOverride: ac.flatFootedOverride },
        ),
      );
    } else limitations.push("Armor class has no recorded breakdown.");
    for (const [save, a] of [
      ["fortitude", "con"],
      ["reflex", "dex"],
      ["will", "wis"],
    ] as const) {
      const s = c?.savingThrows?.[save];
      if (s?.base !== undefined)
        statistics.push(
          statistic("save." + save, {
            base: s.base,
            ability: s.ability ?? modifiers[a],
            racial: s.racial ?? 0,
            equipment: s.equipment ?? 0,
            resistance: s.resistance ?? 0,
            miscellaneous: s.miscellaneous ?? 0,
            temporary: s.temporary ?? 0,
          }),
        );
    }
    if (c?.initiative) {
      const i = c.initiative;
      statistics.push(
        statistic("initiative", {
          base: i.base ?? 0,
          ability: i.ability ?? modifiers.dex,
          racial: i.racial ?? 0,
          equipment: i.equipment ?? 0,
          resistance: i.resistance ?? 0,
          miscellaneous: i.miscellaneous ?? 0,
          temporary: i.temporary ?? 0,
        }),
      );
    }
    if (c?.baseAttackBonus !== undefined) {
      const size = sizeModifiers[d?.identity?.size ?? "medium"];
      statistics.push(
        statistic("attack.melee", {
          base: c.baseAttackBonus,
          ability: modifiers.str,
          size,
          miscellaneous: c.meleeMisc ?? 0,
        }),
      );
      statistics.push(
        statistic("attack.ranged", {
          base: c.baseAttackBonus,
          ability: modifiers.dex,
          size,
          miscellaneous: c.rangedMisc ?? 0,
        }),
      );
      if (c.grappleModifier !== undefined)
        statistics.push(statistic("attack.grapple", { recorded: c.grappleModifier }));
    }
    // Only calculate a skill when the record names its key ability. No
    // inference from an unverified catalog ID or arbitrary text.
    for (const skill of sheet.skillRankHalves) {
      const extra = d?.skills?.modifiers?.find((x) => x.skillId === skill.skillId);
      if (!extra?.ability) continue;
      statistics.push(
        statistic("skill." + skill.skillId, {
          ranks: Math.floor(skill.halves / 2),
          ability: modifiers[extra.ability],
          miscellaneous: extra.miscellaneous ?? 0,
          temporary: extra.temporary ?? 0,
          armorCheckPenalty: extra.armorCheckPenalty ?? 0,
        }),
      );
    }
    return {
      statistics: statistics.map((s) =>
        statistic(s.key, {
          ...Object.fromEntries(s.components.map((c) => [c.key, c.value])),
          ...classicFeatBonuses(sheet, s.key),
        }),
      ),
      limitations,
    };
  },
};
