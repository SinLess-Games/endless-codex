import {
  characterSheetSchema,
  CampaignSystem as System,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicRecordedLevel } from "./dnd35-progression";
import { psionicFeatEligibility } from "./dnd35-psionic-feats";
type Classic = Extract<CharacterSheet, { system: System.Dnd35 }>;
const norm = (id: string) => id.replace(/^srd35-(?:variant-)?feat-/, "");
const has = (s: Classic, id: string) => !!s.details?.feats?.some((x) => norm(x.featId) === id);
const ranks = (s: Classic, id: string) =>
  Math.max(
    0,
    ...s.skillRankHalves
      .filter((x) => x.skillId.replace(/^srd35-skill-/, "") === id)
      .map((x) => x.halves / 2),
  );
export const fifthSixthIds = [
  "combat-archery",
  "combat-casting",
  "combat-expertise",
  "combat-manifestation",
  "combat-reflexes",
  "conductivity",
  "controlled-immolation",
  "craft-cognizance-crystal",
  "craft-construct",
  "craft-dorje",
  "craft-epic-magic-arms-and-armor",
  "craft-epic-rod",
  "craft-epic-staff",
  "craft-epic-wondrous-item",
  "craft-magic-arms-and-armor",
  "craft-psicrown",
  "craft-psionic-arms-and-armor",
  "craft-psionic-construct",
  "craft-rod",
  "craft-staff",
] as const;
export const furtherExposureSpells = [
  "call-lightning",
  "lightning-bolt",
  "chain-lightning",
  "fireball",
  "delayed-blast-fireball",
] as const;
const exposure: Record<string, string[]> = {
  conductivity: ["call-lightning", "lightning-bolt", "chain-lightning"],
  "controlled-immolation": ["fireball", "delayed-blast-fireball"],
};
const casterRequirements: Record<string, number> = {
  "craft-magic-arms-and-armor": 5,
  "craft-rod": 9,
  "craft-staff": 12,
};
const epicRequirements: Record<string, number> = {
  "craft-epic-magic-arms-and-armor": 28,
  "craft-epic-rod": 32,
  "craft-epic-staff": 35,
  "craft-epic-wondrous-item": 26,
};
export function fifthSixthEligibility(s: Classic, raw: string) {
  const id = norm(raw),
    d = s.details,
    missing: string[] = [];
  if (!fifthSixthIds.some((x) => x === id)) return null;
  if (
    [
      "combat-manifestation",
      "craft-cognizance-crystal",
      "craft-dorje",
      "craft-psicrown",
      "craft-psionic-arms-and-armor",
      "craft-psionic-construct",
    ].includes(id)
  )
    return psionicFeatEligibility(s, id);
  if (
    id === "combat-expertise" &&
    s.abilityScores.int + (d?.abilities?.inherent?.int ?? 0) - (d?.abilities?.drain?.int ?? 0) < 13
  )
    missing.push("int:13");
  if (id === "combat-archery" || Object.prototype.hasOwnProperty.call(epicRequirements, id)) {
    if ((classicRecordedLevel(s)?.characterLevel ?? 0) < 21) missing.push("epic-level:21");
  }
  if (id === "combat-archery")
    for (const x of ["dodge", "mobility", "point-blank-shot"])
      if (!has(s, x)) missing.push("feat:" + x);
  if (id === "craft-construct")
    for (const x of ["craft-magic-arms-and-armor", "craft-wondrous-item"])
      if (!has(s, x)) missing.push("feat:" + x);
  if (
    Object.prototype.hasOwnProperty.call(casterRequirements, id) &&
    !d?.spellcasting?.some((x) => (x.casterLevel ?? 0) >= casterRequirements[id])
  )
    missing.push("caster-level:" + casterRequirements[id]);
  if (Object.prototype.hasOwnProperty.call(epicRequirements, id)) {
    const required = id.replace("craft-epic-", "craft-");
    if (!has(s, required)) missing.push("feat:" + required);
    for (const sk of ["knowledge-arcana", "spellcraft"])
      if (ranks(s, sk) < epicRequirements[id])
        missing.push("skill:" + sk + ":" + epicRequirements[id]);
  }
  if (exposure[id]) {
    if (!d?.featContext?.spelltouchedEnabled) missing.push("spelltouched-variant");
    if (!d?.featContext?.spellExposure?.some((x) => exposure[id].includes(x)))
      missing.push("qualifying-spell-exposure");
  }
  return { status: missing.length ? ("unmet" as const) : ("met" as const), missing };
}
export function activeFifthSixth(s: Classic, id: string) {
  return has(s, id) && fifthSixthEligibility(s, id)?.status === "met";
}
export function combatCastingBonus(s: Classic, task: string) {
  return ["cast-defensively", "cast-grappled", "cast-pinned"].includes(task) &&
    activeFifthSixth(s, "combat-casting")
    ? 4
    : 0;
}
export function combatExpertiseAmount(s: Classic, requested: number) {
  if (
    !activeFifthSixth(s, "combat-expertise") ||
    !Number.isInteger(requested) ||
    requested < 1 ||
    requested > Math.min(5, s.details?.combat?.baseAttackBonus ?? 0)
  )
    return null;
  return requested;
}
export function expertiseDodge(s: Classic) {
  return s.details?.featContext?.expertise?.amount ?? 0;
}
export function opportunityAllowance(s: Classic, flatFooted: boolean, dexPenalty = 0) {
  if (!activeFifthSixth(s, "combat-reflexes")) return flatFooted ? 0 : 1;
  const dex =
    s.abilityScores.dex +
    (s.details?.abilities?.inherent?.dex ?? 0) +
    (s.details?.abilities?.temporary?.dex ?? 0) -
    (s.details?.abilities?.drain?.dex ?? 0) -
    (s.details?.abilities?.damage?.dex ?? 0) -
    (s.details?.abilities?.burn?.dex ?? 0);
  return 1 + Math.max(0, Math.floor((Math.max(0, dex - dexPenalty) - 10) / 2));
}
export function combatArcheryWeapon(id: string | undefined) {
  return (
    !!id &&
    [
      "longbow",
      "longbow-composite",
      "shortbow",
      "shortbow-composite",
      "composite-longbow",
      "composite-shortbow",
    ].includes(id.replace(/^srd35-weapon-/, ""))
  );
}
export function combatArcherySafe(s: Classic, weapon: "bow" | "other") {
  return weapon === "bow" && activeFifthSixth(s, "combat-archery");
}
export function conductivityReaction(
  s: Classic,
  damage: number,
  distance: number,
  reflex: number,
  roll: (n: number) => number,
) {
  if (
    !activeFifthSixth(s, "conductivity") ||
    !Number.isSafeInteger(damage) ||
    damage <= 0 ||
    !Number.isFinite(distance) ||
    distance < 0 ||
    distance > 30 ||
    !Number.isSafeInteger(reflex)
  )
    return null;
  const n = roll(20);
  if (!Number.isInteger(n) || n < 1 || n > 20) return null;
  const cha =
    s.abilityScores.cha +
    (s.details?.abilities?.inherent?.cha ?? 0) +
    (s.details?.abilities?.temporary?.cha ?? 0) -
    (s.details?.abilities?.drain?.cha ?? 0) -
    (s.details?.abilities?.damage?.cha ?? 0) -
    (s.details?.abilities?.burn?.cha ?? 0);
  const dc = 16 + Math.floor((cha - 10) / 2),
    success = n === 20 || (n !== 1 && n + reflex >= dc);
  return { roll: n, dc, success, damage: Math.floor(damage / (success ? 4 : 2)) };
}
export function controlledIgnition(
  s: Classic,
  clock: { encounterId: string; version: number; order: { characterId: string }[] },
  roll: (n: number) => number,
) {
  if (!activeFifthSixth(s, "controlled-immolation") || !clock.order.length) return null;
  const n = roll(4);
  if (!Number.isInteger(n) || n < 1 || n > 4) return null;
  return {
    rounds: n,
    sheet: characterSheetSchema.parse({
      ...s,
      details: {
        ...s.details,
        featContext: {
          ...s.details?.featContext,
          immolation: {
            encounterId: clock.encounterId,
            expiresVersion: clock.version + n * clock.order.length,
          },
        },
      },
    }) as Classic,
  };
}
export function immolationActive(s: Classic) {
  return activeFifthSixth(s, "controlled-immolation") && !!s.details?.featContext?.immolation;
}
export function immolationDamage(s: Classic, mode: string, roll: (n: number) => number) {
  if (!immolationActive(s) || !["melee", "natural"].includes(mode)) return 0;
  const die = roll(6);
  return Number.isInteger(die) && die >= 1 && die <= 6 ? die : null;
}
export function epicCraftQuote(
  s: Classic,
  family: "weapon" | "armor" | "rod" | "staff" | "wondrous",
  marketCopper: number,
) {
  const id =
    family === "armor" || family === "weapon"
      ? "craft-epic-magic-arms-and-armor"
      : family === "wondrous"
        ? "craft-epic-wondrous-item"
        : "craft-epic-" + family;
  if (!activeFifthSixth(s, id) || !Number.isSafeInteger(marketCopper) || marketCopper <= 0)
    return null;
  return {
    materialCopper: Math.ceil(marketCopper / 2),
    experience: Math.floor(marketCopper / 10000) + 10000,
    days: Math.max(1, Math.ceil(marketCopper / 100000)),
  };
}
export function psionicCraftQuote(
  s: Classic,
  category:
    "cognizance-crystal" | "dorje" | "psicrown" | "arms-and-armor" | "construct" | "universal",
  marketCopper: number,
) {
  const feat = (
    {
      "cognizance-crystal": "craft-cognizance-crystal",
      dorje: "craft-dorje",
      psicrown: "craft-psicrown",
      "arms-and-armor": "craft-psionic-arms-and-armor",
      construct: "craft-psionic-construct",
      universal: "craft-universal-item",
    } as const
  )[category];
  if (
    !feat ||
    !(feat === "craft-universal-item"
      ? has(s, feat) && psionicFeatEligibility(s, feat).status === "met"
      : activeFifthSixth(s, feat)) ||
    !Number.isSafeInteger(marketCopper) ||
    marketCopper <= 0
  )
    return null;
  return {
    materialCopper: Math.ceil(marketCopper / 2),
    experience: Math.floor(marketCopper / 2500),
    days: Math.max(1, Math.ceil(marketCopper / 100000)),
  };
}
export function constructRepairQuote(s: Classic, damage: number) {
  if (
    !activeFifthSixth(s, "craft-construct") ||
    !Number.isSafeInteger(damage) ||
    damage < 1 ||
    damage > 20
  )
    return null;
  return { repairHp: damage, copper: damage * 5000, days: 1 };
}

export function recordConductivity(
  raw: unknown,
  damage: number,
  kind: string,
  clock: { encounterId: string; version: number },
  operationId: string,
) {
  const parsed = characterSheetSchema.safeParse(raw);
  if (
    !parsed.success ||
    parsed.data.system !== System.Dnd35 ||
    kind !== "electricity" ||
    damage <= 0 ||
    !activeFifthSixth(parsed.data, "conductivity")
  )
    return raw;
  const s = parsed.data;
  return characterSheetSchema.parse({
    ...s,
    details: {
      ...s.details,
      featContext: {
        ...s.details?.featContext,
        conductivity: {
          encounterId: clock.encounterId,
          version: clock.version,
          damage,
          operationId,
        },
      },
    },
  });
}

// Only a resolved, qualifying exposure may unlock a spelltouched feat.
export function recordFifthSixthSpellExposure(
  raw: unknown,
  spellId: string,
  result: {
    save?: { success: boolean };
    attackHit?: boolean;
    resisted?: boolean;
    arcaneFailure?: { failed: boolean };
    conditionFailure?: { failed: boolean };
  },
  saveRequired: boolean,
) {
  const parsed = characterSheetSchema.safeParse(raw);
  if (!parsed.success || parsed.data.system !== System.Dnd35) return raw;
  const s = parsed.data,
    context = s.details?.featContext;
  if (
    !context?.spelltouchedEnabled ||
    !furtherExposureSpells.some((id) => id === spellId) ||
    context.spellExposure?.includes(spellId) ||
    (context.spellExposure?.length ?? 0) >= 64 ||
    result.attackHit === false ||
    result.resisted ||
    result.arcaneFailure?.failed ||
    result.conditionFailure?.failed ||
    (saveRequired && result.save?.success !== false)
  )
    return raw;
  return characterSheetSchema.parse({
    ...s,
    details: {
      ...s.details,
      featContext: { ...context, spellExposure: [...(context.spellExposure ?? []), spellId] },
    },
  });
}
