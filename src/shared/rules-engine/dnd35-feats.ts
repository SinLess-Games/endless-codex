import { firstTenEligibility } from "./dnd35-feat-first-ten";
import { psionicFeatEligibility, psionicFeatPassive, psionicFeatRule } from "./dnd35-psionic-feats";
import { fighterFeatEligibility, verifiedFighter } from "./dnd35-fighter";
import { rangerStyleFeats } from "./dnd35-ranger";
import type { CampaignSystem, CharacterSheet } from "@/shared/schemas/campaign-persistence";

type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Ability = keyof Classic["abilityScores"];
type Requirement = { ability: Ability; minimum: number } | { bab: number } | { feat: string };
type Passive = Readonly<Record<string, number>>;
type Rule = { requires?: readonly Requirement[]; passive?: Passive; skillChoice?: boolean };
const skillPair = (a: string, b: string): Rule => ({
  passive: { ["skill." + a]: 2, ["skill." + b]: 2 },
});
const threshold = (ability: Ability, minimum: number): Requirement => ({ ability, minimum });
const feat = (id: string): Requirement => ({ feat: id });
// Review against the pinned OGL Revised SRD Feats source. Original mechanics
// representation, not arbitrary catalog or Vectorize instructions.
const rules: Readonly<Record<string, Rule>> = {
  acrobatic: skillPair("jump", "tumble"),
  agile: skillPair("balance", "escape-artist"),
  alertness: skillPair("listen", "spot"),
  "animal-affinity": skillPair("handle-animal", "ride"),
  athletic: skillPair("climb", "swim"),
  deceitful: skillPair("disguise", "forgery"),
  "deft-hands": skillPair("sleight-of-hand", "use-rope"),
  diligent: skillPair("appraise", "decipher-script"),
  investigator: skillPair("gather-information", "search"),
  "magical-aptitude": skillPair("spellcraft", "use-magic-device"),
  negotiator: skillPair("diplomacy", "sense-motive"),
  "nimble-fingers": skillPair("disable-device", "open-lock"),
  persuasive: skillPair("bluff", "intimidate"),
  "self-sufficient": skillPair("heal", "survival"),
  stealthy: skillPair("hide", "move-silently"),
  "great-fortitude": { passive: { "save.fortitude": 2 } },
  "iron-will": { passive: { "save.will": 2 } },
  "lightning-reflexes": { passive: { "save.reflex": 2 } },
  "improved-initiative": { passive: { initiative: 4 } },
  "skill-focus": { skillChoice: true },
  "power-attack": { requires: [threshold("str", 13)] },
  cleave: { requires: [threshold("str", 13), feat("power-attack")] },
  "great-cleave": {
    requires: [threshold("str", 13), feat("cleave"), feat("power-attack"), { bab: 4 }],
  },
  "improved-bull-rush": { requires: [threshold("str", 13), feat("power-attack")] },
  "combat-expertise": { requires: [threshold("int", 13)] },
  "improved-trip": { requires: [threshold("int", 13), feat("combat-expertise")] },
  dodge: { requires: [threshold("dex", 13)] },
  mobility: { requires: [threshold("dex", 13), feat("dodge")] },
  "spring-attack": {
    requires: [threshold("dex", 13), feat("dodge"), feat("mobility"), { bab: 4 }],
  },
  "weapon-finesse": { requires: [{ bab: 1 }] },
  "two-weapon-fighting": { requires: [threshold("dex", 15)] },
  "improved-two-weapon-fighting": {
    requires: [threshold("dex", 17), feat("two-weapon-fighting"), { bab: 6 }],
  },
  "greater-two-weapon-fighting": {
    requires: [
      threshold("dex", 19),
      feat("improved-two-weapon-fighting"),
      feat("two-weapon-fighting"),
      { bab: 11 },
    ],
  },
};
function coreId(id: string) {
  return id.startsWith("srd35-feat-") ? id.slice("srd35-feat-".length) : id;
}
function reviewedRule(id: string): Rule | undefined {
  return Object.prototype.hasOwnProperty.call(rules, id) ? rules[id] : undefined;
}
function effective(sheet: Classic, a: Ability): number {
  const details = sheet.details?.abilities;
  return Math.max(
    0,
    sheet.abilityScores[a] +
      (details?.inherent?.[a] ?? 0) +
      (details?.temporary?.[a] ?? 0) -
      (details?.damage?.[a] ?? 0) -
      (details?.drain?.[a] ?? 0),
  );
}
// Reports standard prerequisites, not a grant decision. Special grants,
// class bonus exceptions, feat slots, and unreviewed feats are not inferred.
export function classicFeatEligibility(
  sheet: Classic,
  rawId: string,
  choice?: string,
): {
  status: "met" | "unmet" | "unknown";
  missing: string[];
} {
  const style = new Set(rangerStyleFeats(sheet));
  const owned = new Set([
    ...(sheet.details?.feats?.map((entry) => coreId(entry.featId)) ?? []),
    ...style,
  ]);
  function check(
    id: string,
    seen: Set<string>,
    selected?: string,
  ): { status: "met" | "unmet" | "unknown"; missing: string[] } {
    if (style.has(id)) return { status: "met", missing: [] };
    const rule = reviewedRule(id);
    if (!rule || seen.has(id)) return { status: "unknown", missing: [] };
    const missing: string[] = [];
    for (const r of rule.requires ?? []) {
      if ("ability" in r && effective(sheet, r.ability) < r.minimum)
        missing.push(r.ability + ":" + r.minimum);
      else if ("bab" in r && (sheet.details?.combat?.baseAttackBonus ?? -1) < r.bab)
        missing.push("bab:" + r.bab);
      else if (
        "feat" in r &&
        (!owned.has(r.feat) || check(r.feat, new Set([...seen, id])).status !== "met")
      )
        missing.push("feat:" + r.feat);
    }
    if (
      rule.skillChoice &&
      (!selected ||
        !/^[a-z0-9][a-z0-9._-]{0,95}$/.test(selected) ||
        !sheet.skillRankHalves.some((skill) => skill.skillId === selected))
    )
      missing.push("recorded-skill-choice");
    return { status: missing.length ? "unmet" : "met", missing };
  }
  const first = firstTenEligibility(sheet, rawId, choice);
  if (first) return first;
  if (psionicFeatRule(rawId)) return psionicFeatEligibility(sheet, rawId, choice);
  const fighterLike =
    verifiedFighter(sheet) ||
    (sheet.details?.psychicWarrior &&
      sheet.details.advancement?.classLevels?.some(
        (x) => x.classId === "psychic-warrior" && x.level === sheet.details?.psychicWarrior?.level,
      ));
  const f = fighterLike ? fighterFeatEligibility(sheet, rawId, choice) : null;
  return f && f.status !== "unknown" ? f : check(coreId(rawId), new Set(), choice);
}
export function classicFeatBonuses(sheet: Classic, statistic: string): Record<string, number> {
  const parts: Record<string, number> = {};
  // Existing sheets may already include feat bonuses in recorded modifiers.
  // Explicit opt-in declares those modifiers exclude the derived feat effects.
  if (sheet.details?.featRulesMode !== "derived") return parts;
  for (const entry of sheet.details.feats ?? []) {
    const id = coreId(entry.featId);
    const rule = reviewedRule(id);
    if (!rule || classicFeatEligibility(sheet, id, entry.choice).status !== "met") continue;
    const amount =
      rule.skillChoice && statistic === "skill." + entry.choice ? 3 : rule.passive?.[statistic];
    if (amount !== undefined) parts["feat." + id] = amount;
  }
  return { ...parts, ...psionicFeatPassive(sheet, statistic) };
}
