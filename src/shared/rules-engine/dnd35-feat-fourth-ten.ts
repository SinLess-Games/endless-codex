import type { CampaignSystem, CharacterSheet } from "@/shared/schemas/campaign-persistence";
import { classicRecordedLevel } from "./dnd35-progression";
import { barbarianRage } from "./dnd35-barbarian";
import { psionicFeatEligibility, metapsionicCost } from "./dnd35-psionic-feats";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const norm = (x: string) => x.replace(/^srd35-feat-/, "");
const has = (s: Classic, id: string) => !!s.details?.feats?.some((x) => norm(x.featId) === id);
export const fourthTenIds = [
  "brew-potion",
  "bulwark-of-defense",
  "burrowing-power",
  "chain-power",
  "chaotic-mind",
  "chaotic-rage",
  "cleave",
  "cloak-dance",
  "closed-mind",
  "colossal-wild-shape",
] as const;
export function fourthTenEligibility(s: Classic, raw: string) {
  const id = norm(raw),
    d = s.details,
    missing: string[] = [];
  if (!fourthTenIds.some((x) => x === id) || id === "cleave") return null;
  if (["burrowing-power", "chain-power", "chaotic-mind", "cloak-dance", "closed-mind"].includes(id))
    return psionicFeatEligibility(s, id);
  if (
    ["bulwark-of-defense", "chaotic-rage", "colossal-wild-shape"].includes(id) &&
    (classicRecordedLevel(s)?.characterLevel ?? 0) < 21
  )
    missing.push("epic-level:21");
  if (id === "brew-potion" && !d?.spellcasting?.some((x) => (x.casterLevel ?? 0) >= 3))
    missing.push("caster-level:3");
  if (id === "bulwark-of-defense") {
    if (
      s.abilityScores.con + (d?.abilities?.inherent?.con ?? 0) - (d?.abilities?.drain?.con ?? 0) <
      25
    )
      missing.push("con:25");
    if (
      !d?.features?.some((x) => x.featureId === "defensive-stance" && (x.uses?.maximum ?? 0) >= 3)
    )
      missing.push("defensive-stance:3");
  }
  if (id === "chaotic-rage") {
    if (!d?.identity?.alignment?.startsWith("c")) missing.push("chaotic-alignment");
    if ((d?.barbarian?.level ?? 0) < 16) missing.push("rage-uses:5");
  }
  if (id === "colossal-wild-shape" && !has(s, "gargantuan-wild-shape"))
    missing.push("gargantuan-wild-shape");
  return { status: missing.length ? ("unmet" as const) : ("met" as const), missing };
}
export function chaoticRage(s: Classic, t: Classic) {
  const active =
    has(s, "chaotic-rage") &&
    fourthTenEligibility(s, "chaotic-rage")?.status === "met" &&
    !!barbarianRage(s);
  return {
    aligned: active,
    bonusDice: active && t.details?.identity?.alignment?.startsWith("l") ? 2 : 0,
  };
}
export function bulwarkDefense(s: Classic) {
  return has(s, "bulwark-of-defense") &&
    fourthTenEligibility(s, "bulwark-of-defense")?.status === "met" &&
    s.details?.featContext?.defensiveStanceActive
    ? { str: 4, con: 6, resistance: 4, dodge: 6 }
    : null;
}
export function cloakDanceConcealment(s: Classic) {
  return s.details?.featContext?.cloakDance?.percent ?? 0;
}
export function colossalWildShape(s: Classic) {
  return (
    has(s, "colossal-wild-shape") &&
    fourthTenEligibility(s, "colossal-wild-shape")?.status === "met"
  );
}
export function burrowingPowerCheck(
  s: Classic,
  baseCost: number,
  level: number,
  hardness: number,
  thicknessFeet: number,
  modifier: number,
  roll: (sides: number) => number,
) {
  const cost = metapsionicCost(s, "burrowing-power", baseCost, level);
  if (
    cost === null ||
    !Number.isFinite(thicknessFeet) ||
    thicknessFeet < 0 ||
    !Number.isSafeInteger(hardness) ||
    hardness < 0 ||
    !Number.isSafeInteger(modifier)
  )
    return null;
  const die = roll(20);
  if (!Number.isInteger(die) || die < 1 || die > 20) return null;
  const dc = 10 + hardness + Math.max(1, Math.ceil(thicknessFeet));
  return {
    cost,
    dc,
    roll: die,
    total: die + modifier,
    success: die + modifier >= dc,
    spendFocus: true,
  };
}
export function chainPowerTargets(
  s: Classic,
  baseCost: number,
  level: number,
  primary: { id: string; damage: number; energy: string },
  secondaries: readonly { id: string; distanceFeet: number }[],
) {
  const cost = metapsionicCost(s, "chain-power", baseCost, level);
  if (
    cost === null ||
    !["acid", "cold", "electricity", "fire", "sonic"].includes(primary.energy) ||
    !Number.isSafeInteger(primary.damage) ||
    primary.damage < 0 ||
    secondaries.length > Math.min(20, level) ||
    new Set([primary.id, ...secondaries.map((x) => x.id)]).size !== secondaries.length + 1 ||
    secondaries.some(
      (x) => !Number.isFinite(x.distanceFeet) || x.distanceFeet < 0 || x.distanceFeet > 30,
    )
  )
    return null;
  return {
    cost,
    spendFocus: true,
    targets: [
      { id: primary.id, damage: primary.damage },
      ...secondaries.map((x) => ({ id: x.id, damage: Math.floor(primary.damage / 2) })),
    ],
  };
}
export function chaoticMindBlocksInsight(target: Classic, source: "psionic" | "magic" | "other") {
  return (
    source === "psionic" &&
    has(target, "chaotic-mind") &&
    psionicFeatEligibility(target, "chaotic-mind").status === "met"
  );
}

// Chaotic Mind suppresses an opposing character's psionic insight,
// not ordinary magical insight or the chaotic character's own benefits.
export function withoutOpposedPsionicInsight(s: Classic, opponent: Classic): Classic {
  return chaoticMindBlocksInsight(opponent, "psionic")
    ? {
        ...s,
        details: {
          ...s.details,
          conditions: s.details?.conditions?.filter(
            (c) => !(c.spellModifier?.type === "insight" && c.sourceId?.startsWith("srd35-power-")),
          ),
        },
      }
    : s;
}

export function gargantuanWildShape(s: Classic) {
  return (
    has(s, "gargantuan-wild-shape") &&
    (s.details?.druid?.level ?? 0) >= 15 &&
    (classicRecordedLevel(s)?.characterLevel ?? 0) >= 21
  );
}
