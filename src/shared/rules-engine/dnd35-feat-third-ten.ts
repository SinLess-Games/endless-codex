import type { CampaignSystem, CharacterSheet } from "@/shared/schemas/campaign-persistence";
import { classicRecordedLevel } from "./dnd35-progression";
import { psionicFeatEligibility } from "./dnd35-psionic-feats";
import { clericDomains } from "@/shared/schemas/dnd35-cleric";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const norm = (x: string) => x.replace(/^srd35-(?:variant-)?feat-/, "");
const count = (s: Classic, id: string) =>
  s.details?.feats?.filter((x) => norm(x.featId) === id).length ?? 0;
const has = (s: Classic, id: string) => count(s, id) > 0;
const ranks = (s: Classic, id: string) =>
  Math.max(
    0,
    ...s.skillRankHalves
      .filter((x) => x.skillId.replace(/^srd35-skill-/, "") === id)
      .map((x) => x.halves / 2),
  );
const score = (s: Classic, a: keyof Classic["abilityScores"]) =>
  s.abilityScores[a] +
  (s.details?.abilities?.inherent?.[a] ?? 0) -
  (s.details?.abilities?.drain?.[a] ?? 0) -
  (s.details?.abilities?.burn?.[a] ?? 0);
const size = [
  "fine",
  "diminutive",
  "tiny",
  "small",
  "medium",
  "large",
  "huge",
  "gargantuan",
  "colossal",
];
export const thirdTenIds = [
  "awesome-blow",
  "bane-of-enemies",
  "bladeproof-skin",
  "blind-fight",
  "blinding-speed",
  "blindsight-5-ft-radius",
  "body-fuel",
  "bonus-domain",
  "boost-construct",
  "breadth-of-knowledge",
] as const;
export const extraExposureSpells = ["stoneskin", "iron-body", "legend-lore", "vision"] as const;
const exposures: Record<string, string[]> = {
  "bladeproof-skin": ["stoneskin", "iron-body"],
  "breadth-of-knowledge": ["legend-lore", "vision"],
};
export function thirdTenEligibility(s: Classic, raw: string, choice?: string) {
  const id = norm(raw),
    missing: string[] = [],
    d = s.details;
  if (!thirdTenIds.some((x) => x === id)) return null;
  if (["body-fuel", "boost-construct"].includes(id)) return psionicFeatEligibility(s, id);
  if (
    ["bane-of-enemies", "blinding-speed", "bonus-domain"].includes(id) &&
    (classicRecordedLevel(s)?.characterLevel ?? 0) < 21
  )
    missing.push("epic-level:21");
  if (id === "awesome-blow") {
    if (score(s, "str") < 25) missing.push("str:25");
    for (const f of ["power-attack", "improved-bull-rush"])
      if (!has(s, f)) missing.push("feat:" + f);
    if (size.indexOf(d?.identity?.size ?? "medium") < 5) missing.push("size:large");
  }
  if (id === "bane-of-enemies") {
    if (ranks(s, "survival") < 24) missing.push("skill:survival:24");
    if ((d?.ranger?.enemies?.length ?? 0) < 5) missing.push("favored-enemies:5");
  }
  if (id === "blinding-speed" && score(s, "dex") < 25) missing.push("dex:25");
  if (id === "blindsight-5-ft-radius") {
    if ((d?.combat?.baseAttackBonus ?? 0) < 4) missing.push("bab:4");
    if (!has(s, "blind-fight")) missing.push("feat:blind-fight");
    if (score(s, "wis") < 19) missing.push("wis:19");
  }
  if (id === "bonus-domain") {
    if (score(s, "wis") < 21) missing.push("wis:21");
    if (
      !d?.spellcasting?.some(
        (x) =>
          x.tradition === "divine" &&
          x.slots?.some((y) => y.level === 9 && (y.base ?? 0) + (y.bonus ?? 0) > 0),
      )
    )
      missing.push("ninth-level-divine-spells");
    if (
      !choice ||
      !clericDomains.some((x) => x === choice) ||
      !d?.cleric?.patronDomains?.some((x) => x === choice) ||
      d.cleric.domains.some((x) => x === choice)
    )
      missing.push("available-patron-domain");
    if (
      choice &&
      ["chaos", "law", "good", "evil"].includes(choice) &&
      !d?.identity?.alignment?.includes(
        ({ chaos: "c", law: "l", good: "g", evil: "e" } as Record<string, string>)[choice],
      )
    )
      missing.push("alignment-domain");
    // The War domain also needs the already recorded deity weapon.
    if (choice === "war" && !d?.cleric?.favoredWeapon) missing.push("deity-weapon");
  }
  if (exposures[id]) {
    if (!d?.featContext?.spelltouchedEnabled) missing.push("spelltouched-variant");
    if (!d?.featContext?.spellExposure?.some((x) => exposures[id].includes(x)))
      missing.push("qualifying-spell-exposure");
  }
  return { status: missing.length ? ("unmet" as const) : ("met" as const), missing };
}
export function activeThirdFeat(s: Classic, id: string) {
  return has(s, id) && thirdTenEligibility(s, id)?.status === "met";
}
export function bladeproofSkin(s: Classic) {
  return activeThirdFeat(s, "bladeproof-skin") ? 3 : 0;
}
export function breadthOfKnowledge(s: Classic) {
  return activeThirdFeat(s, "breadth-of-knowledge");
}
export function blindFight(s: Classic) {
  return activeThirdFeat(s, "blind-fight");
}
export function blindsightRange(s: Classic) {
  return Math.max(
    activeThirdFeat(s, "blindsight-5-ft-radius") ? 5 : 0,
    ...(s.details?.combat?.senses ?? [])
      .filter((x) => x.senseId === "blindsight")
      .map((x) => x.rangeFeet ?? 0),
  );
}
export function concealmentHit(
  s: Classic,
  percent: number,
  melee: boolean,
  roll: (n: number) => number,
) {
  if (percent === 0) return true;
  const n = roll(100);
  if (!Number.isInteger(n) || n < 1 || n > 100) throw Error("Invalid concealment die");
  if (n > percent) return true;
  if (!melee || !blindFight(s)) return false;
  const retry = roll(100);
  if (!Number.isInteger(retry) || retry < 1 || retry > 100) throw Error("Invalid concealment die");
  return retry > percent;
}
// Constitution burn changes hit points by one per actual Hit Die for
// each modifier step; level adjustment is not a Hit Die.
export function bodyFuelHitPoints(s: Classic, nextBurn: number) {
  const d = s.details,
    hp = d?.combat?.hitPoints;
  if (hp?.maximum === undefined || hp.current === undefined) return hp;
  const base =
    s.abilityScores.con +
    (d?.abilities?.inherent?.con ?? 0) +
    (d?.abilities?.temporary?.con ?? 0) -
    (d?.abilities?.damage?.con ?? 0) -
    (d?.abilities?.drain?.con ?? 0);
  const oldBurn = d?.abilities?.burn?.con ?? 0;
  const hd =
    (d?.advancement?.racialHitDice ?? 0) +
    (d?.advancement?.classLevels ?? []).reduce((n, c) => n + c.level, 0);
  const delta =
    (Math.floor((base - nextBurn - 10) / 2) - Math.floor((base - oldBurn - 10) / 2)) *
    Math.max(1, hd);
  const maximum = Math.max(Math.max(1, hd), hp.maximum + delta);
  return { ...hp, maximum, current: Math.min(maximum, hp.current + maximum - hp.maximum) };
}
export function bodyFuel(s: Classic, units: number) {
  const d = s.details,
    p = d?.psionics,
    kind = d?.identity?.creatureTypeId?.replace(/^srd35-creature-type-/, "");
  if (
    !activeThirdFeat(s, "body-fuel") ||
    !p ||
    ["construct", "undead"].includes(kind ?? "") ||
    d?.druid?.shape ||
    !Number.isInteger(units) ||
    units < 1 ||
    units > 20 ||
    (p.currentPowerPoints ?? 0) + 2 * units > (p.maximumPowerPoints ?? 0) ||
    (["str", "dex", "con"] as const).some(
      (a) => score(s, a) - (d?.abilities?.damage?.[a] ?? 0) - units < 1,
    )
  )
    return null;
  const burn = d?.abilities?.burn ?? {};
  return {
    ...s,
    details: {
      ...d,
      abilities: {
        ...d?.abilities,
        burn: {
          ...burn,
          str: (burn.str ?? 0) + units,
          dex: (burn.dex ?? 0) + units,
          con: (burn.con ?? 0) + units,
        },
      },
      ...(d?.combat?.hitPoints
        ? { combat: { ...d.combat, hitPoints: bodyFuelHitPoints(s, (burn.con ?? 0) + units) } }
        : {}),
      psionics: { ...p, currentPowerPoints: (p.currentPowerPoints ?? 0) + 2 * units },
    },
  } as Classic;
}
export function blindingSpeedBudget(s: Classic) {
  return activeThirdFeat(s, "blinding-speed") ? 5 * count(s, "blinding-speed") : 0;
}
export function blindingSpeedActive(s: Classic) {
  return !!s.details?.featContext?.blindingSpeed?.active;
}
export function baneEnemy(s: Classic, t: Classic) {
  if (!activeThirdFeat(s, "bane-of-enemies")) return false;
  const type = t.details?.identity?.creatureTypeId?.replace(/^srd35-creature-type-/, "");
  const keys =
    type === "humanoid" || type === "outsider"
      ? (t.details?.identity?.subtypeIds ?? []).map((x) => type + "-" + x)
      : [type];
  return !!s.details?.ranger?.enemies.some((x) => keys.includes(x.id));
}
export function awesomeBlowEligible(s: Classic, t: Classic) {
  return (
    activeThirdFeat(s, "awesome-blow") &&
    size.indexOf(s.details?.identity?.size ?? "medium") >
      size.indexOf(t.details?.identity?.size ?? "medium") &&
    !t.details?.conditions?.some((x) => x.conditionId === "incorporeal")
  );
}
export function boostedConstructMenu(
  s: Classic,
  selected: readonly { menu: "a" | "b" | "c"; ability: string }[],
  extra: { menu: "a" | "b" | "c"; ability: string },
) {
  if (
    !activeThirdFeat(s, "boost-construct") ||
    !selected.length ||
    !selected.some((x) => x.menu === extra.menu) ||
    selected.some((x) => x.ability === extra.ability) ||
    !extra.ability
  )
    return null;
  return [...selected, extra];
}
