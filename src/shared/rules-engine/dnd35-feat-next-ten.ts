import type { CampaignSystem, CharacterSheet } from "@/shared/schemas/campaign-persistence";
import { classicRecordedLevel } from "./dnd35-progression";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const norm = (x: string) => x.replace(/^srd35-feat-/, "");
const count = (s: Classic, id: string) =>
  s.details?.feats?.filter((x) => norm(x.featId) === id).length ?? 0;
const has = (s: Classic, id: string, choice?: string) =>
  !!s.details?.feats?.some((x) => norm(x.featId) === id && (!choice || x.choice === choice));
const ranks = (s: Classic, skill: string) =>
  Math.max(
    0,
    ...s.skillRankHalves
      .filter((x) => x.skillId.replace(/^srd35-skill-/, "") === skill)
      .map((x) => x.halves / 2),
  );
const epic = (s: Classic) => (classicRecordedLevel(s)?.characterLevel ?? 0) >= 21;
const ninth = (s: Classic) =>
  s.details?.spellcasting?.some(
    (x) =>
      ["arcane", "divine"].includes(x.tradition) &&
      x.slots?.some((slot) => slot.level === 9 && (slot.base ?? 0) + (slot.bonus ?? 0) > 0),
  ) ?? false;
export const nextTenIds = [
  "armor-proficiency-light",
  "armor-proficiency-medium",
  "armor-skin",
  "athletic",
  "augment-summoning",
  "augmented-alchemy",
  "automatic-quicken-spell",
  "automatic-silent-spell",
  "automatic-still-spell",
  "autonomous",
] as const;
const automaticRanks: Record<string, number> = {
  "automatic-quicken-spell": 30,
  "automatic-silent-spell": 24,
  "automatic-still-spell": 27,
};
export function nextTenEligibility(s: Classic, raw: string, lightProficient: boolean) {
  const id = norm(raw),
    missing: string[] = [];
  if (!nextTenIds.some((x) => x === id)) return null;
  if (id === "armor-proficiency-medium" && !lightProficient)
    missing.push("feat:armor-proficiency-light");
  if (id === "augment-summoning" && !has(s, "spell-focus", "conjuration"))
    missing.push("feat:spell-focus-conjuration");
  if (
    id === "armor-skin" ||
    id === "augmented-alchemy" ||
    Object.prototype.hasOwnProperty.call(automaticRanks, id)
  ) {
    if (!epic(s)) missing.push("epic-level:21");
  }
  if (id === "augmented-alchemy") {
    if (
      s.abilityScores.int +
        (s.details?.abilities?.inherent?.int ?? 0) -
        (s.details?.abilities?.drain?.int ?? 0) <
      21
    )
      missing.push("int:21");
    if (ranks(s, "craft-alchemy") < 24) missing.push("skill:craft-alchemy:24");
  }
  if (Object.prototype.hasOwnProperty.call(automaticRanks, id)) {
    if (!has(s, id.slice("automatic-".length)))
      missing.push("feat:" + id.slice("automatic-".length));
    if (ranks(s, "spellcraft") < automaticRanks[id])
      missing.push("skill:spellcraft:" + automaticRanks[id]);
    if (!ninth(s)) missing.push("ninth-level-spells");
  }
  return { status: missing.length ? ("unmet" as const) : ("met" as const), missing };
}
export function armorSkinBonus(s: Classic) {
  return s.details?.featRulesMode === "derived" && epic(s) ? count(s, "armor-skin") : 0;
}
export function automaticMetamagicRank(s: Classic, feat: string) {
  const id = "automatic-" + feat;
  if (
    !Object.prototype.hasOwnProperty.call(automaticRanks, id) ||
    nextTenEligibility(s, id, false)?.status !== "met"
  )
    return -1;
  const copies = count(s, id);
  return copies ? Math.min(9, copies * 3) : -1;
}
export function augmentSummon(
  s: Classic,
  creature: { hitPoints?: number; hitDice?: number; str?: number; con?: number },
) {
  if (
    !has(s, "augment-summoning") ||
    nextTenEligibility(s, "augment-summoning", false)?.status !== "met"
  )
    return undefined;
  if (
    !creature.hitPoints ||
    creature.hitDice === undefined ||
    creature.str === undefined ||
    creature.con === undefined ||
    creature.str <= 0 ||
    creature.con <= 0
  )
    return undefined;
  return {
    strength: creature.str + 4,
    constitution: creature.con + 4,
    bonusHp: Math.ceil(creature.hitDice * 2),
    attackBonus: 2,
    damageBonus: 2,
  };
}
export function augmentedAlchemy(
  s: Classic,
  base: {
    priceCopper: number;
    difficulty: number;
    damage?: number;
    durationRounds?: number;
    areaFeet?: number;
  },
) {
  if (
    !has(s, "augmented-alchemy") ||
    nextTenEligibility(s, "augmented-alchemy", false)?.status !== "met" ||
    !Number.isSafeInteger(base.priceCopper) ||
    base.priceCopper < 1 ||
    !Number.isSafeInteger(base.difficulty) ||
    base.difficulty < 1 ||
    base.priceCopper > 19999999 ||
    base.difficulty > 80
  )
    return null;
  const priceCopper = base.priceCopper * 5,
    difficulty = base.difficulty + 20;
  if (base.damage !== undefined && base.damage > 0)
    return { priceCopper, difficulty, damage: base.damage * 2 };
  if (base.durationRounds !== undefined && base.durationRounds > 0)
    return { priceCopper, difficulty, durationRounds: base.durationRounds * 2 };
  if (base.areaFeet !== undefined && base.areaFeet > 0)
    return { priceCopper, difficulty, areaFeet: base.areaFeet * 2 };
  return null;
}

// Reviewed game-item profiles, not real-world chemical instructions.
export function reviewedAlchemyProfile(id: string) {
  const key = id.replace(/^srd35-equipment-/, "");
  const profiles: Record<string, { damage?: number; durationRounds?: number; areaFeet?: number }> =
    {
      acid: { damage: 6 },
      "alchemist-s-fire": { damage: 6 },
      smokestick: { areaFeet: 10 },
      tindertwig: {},
      antitoxin: { durationRounds: 600 },
      sunrod: { durationRounds: 3600 },
      "tanglefoot-bag": { durationRounds: 4 },
      thunderstone: { durationRounds: 600 },
    };
  return Object.prototype.hasOwnProperty.call(profiles, key) ? profiles[key] : undefined;
}
