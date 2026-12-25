import { z } from "zod";
import type { CampaignSystem, CharacterSheet } from "@/shared/schemas/campaign-persistence";
import { activeThirdFeat } from "./dnd35-feat-third-ten";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const rows = [
  [1, 15, 30, 18, 3, 1, 4, 3, 15, 15, 5, 1, 0],
  [2, 31, 40, 18, 4, 1, 6, 4, 17, 15, 5, 1, 0],
  [3, 36, 40, 20, 7, 1, 6, 7, 21, 15, 5, 1, 0],
  [5, 47, 40, 22, 10, 1, 6, 10, 25, 15, 5, 1, 0],
  [7, 68, 40, 23, 13, 1, 8, 9, 29, 13, 10, 2, 5],
  [10, 85, 40, 25, 17, 1, 8, 11, 33, 13, 10, 2, 10],
  [13, 101, 40, 27, 20, 1, 8, 12, 35, 13, 10, 2, 10],
  [16, 118, 40, 29, 25, 1, 8, 14, 39, 13, 10, 2, 15],
  [19, 144, 50, 33, 28, 2, 6, 16, 43, 11, 15, 2, 15],
] as const;
// Reviewed menu choice identifiers for the pinned SRD profiles.
export const astralMenus = {
  a: [
    "buff",
    "celerity",
    "cleave",
    "deflection",
    "fly",
    "swim",
    "improved-slam",
    "improved-bull-rush",
    "mobility",
    "trip",
    "power-attack",
    "resistance-acid",
    "resistance-cold",
    "resistance-electricity",
    "resistance-fire",
    "resistance-sonic",
  ],
  b: [
    "extra-attack",
    "fast-healing",
    "heavy-deflection",
    "improved-buff",
    "improved-critical",
    "improved-damage-reduction",
    "improved-fly",
    "improved-swim",
    "muscle",
    "energy-touch-acid",
    "energy-touch-cold",
    "energy-touch-fire",
    "energy-touch-electricity",
    "smite",
    "poison-touch",
    "pounce",
    "improved-grab",
    "trample",
  ],
  c: [
    "blindsight",
    "extra-buff",
    "extreme-damage-reduction",
    "extreme-deflection",
    "power-resistance",
    "rend",
    "constrict",
    "spring-attack",
    "natural-invisibility",
    "dimension-slide",
    "concussion",
    "whirlwind-attack",
    "energy-bolt-fire",
    "energy-bolt-cold",
    "energy-bolt-electricity",
    "energy-bolt-sonic",
  ],
} as const;
export const astralChoiceSchema = z.strictObject({
  menu: z.enum(["a", "b", "c"]),
  ability: z.string().min(1).max(64),
});
export const astralChoicesSchema = z.array(astralChoiceSchema).min(1).max(9);
type Choice = z.infer<typeof astralChoiceSchema>;
export function astralConstructProfile(
  level: number,
  choices: readonly Choice[],
  boosted: boolean,
) {
  const r = rows[level - 1];
  if (
    !r ||
    !Number.isInteger(level) ||
    !choices.length ||
    new Set(choices.map((x) => x.ability)).size !== choices.length ||
    choices.some((x) => !(astralMenus[x.menu] as readonly string[]).includes(x.ability)) ||
    choices.filter((x) => x.ability.startsWith("energy-touch-")).length > 1 ||
    choices.filter((x) => x.ability.startsWith("energy-bolt-")).length > 1
  )
    return null;
  const cap = level <= 3 ? 1 : level <= 6 ? 2 : 4,
    weights = { a: 1, b: 2, c: 4 },
    budget = cap * (level === 9 ? 2 : 1);
  if (choices.some((x) => weights[x.menu] > cap)) return null;
  const total = choices.reduce((n, x) => n + weights[x.menu], 0);
  if (
    boosted
      ? !choices.some(
          (x, i) =>
            choices.some((y, j) => i !== j && x.menu === y.menu) &&
            total - weights[x.menu] === budget,
        )
      : total !== budget
  )
    return null;
  const [hd, hp, speed, ac, attack, count, sides, bonus, str, dex, reach, attacks, dr] = r;
  const has = (name: string) => choices.some((x) => x.ability === name);
  const muscle = has("muscle") ? 2 : 0,
    extra = Number(has("extra-attack"));
  const damageSides = has("improved-slam") ? (sides === 4 ? 6 : sides === 6 ? 8 : 10) : sides;
  return {
    level,
    hd,
    grapple: [-1, 4, 7, 10, 18, 22, 25, 30, 38][level - 1] + muscle,
    saves: {
      fortitude: [0, 0, 1, 1, 2, 3, 4, 5, 6][level - 1],
      reflex: [2, 2, 3, 3, 3, 4, 5, 6, 6][level - 1],
      will: [0, 0, 1, 1, 2, 3, 4, 5, 6][level - 1],
    },
    hitPoints:
      hp + (has("buff") ? 5 : 0) + (has("improved-buff") ? 15 : 0) + (has("extra-buff") ? 30 : 0),
    speed: speed + (has("celerity") ? 10 : 0),
    ac:
      ac +
      (has("extreme-deflection") ? 8 : has("heavy-deflection") ? 4 : has("deflection") ? 1 : 0),
    attack: attack + muscle,
    count: has("improved-slam") && count === 2 ? 3 : count,
    sides: has("improved-slam") && count === 2 ? 6 : damageSides,
    damageBonus:
      extra && attacks === 1
        ? Math.floor((str - 10) / 2) + muscle
        : bonus + muscle * (attacks === 1 ? 1.5 : 1),
    str: str + muscle * 2,
    dex,
    reach,
    attacks: attacks + extra,
    dr: dr + (has("improved-damage-reduction") ? 3 : 0) + (has("extreme-damage-reduction") ? 6 : 0),
    fly: has("improved-fly") ? 40 : has("fly") ? 20 : 0,
    swim: has("improved-swim") ? 60 : has("swim") ? 30 : 0,
    fastHealing: has("fast-healing") ? 2 : 0,
    blindsight: has("blindsight") ? 60 : 0,
    powerResistance: has("power-resistance") ? 10 + hd : 0,
    critical: has("improved-critical") ? 19 : 20,
    resistances: choices
      .filter((x) => x.ability.startsWith("resistance-"))
      .map((x) => x.ability.slice(11)),
    energyTouch: choices.find((x) => x.ability.startsWith("energy-touch-"))?.ability.slice(13),
    smite: has("smite"),
    rend: has("rend"),
    trip: has("trip"),
    grab: has("improved-grab") || has("constrict"),
    constrict: has("constrict"),
    trample: has("trample"),
    springAttack: has("spring-attack"),
    cleave: has("cleave"),
    bullRush: has("improved-bull-rush"),
    mobility: has("mobility"),
    whirlwind: has("whirlwind-attack"),
    powerAttack: has("power-attack"),
    poisonTouch: has("poison-touch"),
    pounce: has("pounce"),
    invisible: has("natural-invisibility"),
    dimensionSlide: has("dimension-slide"),
    concussion: has("concussion"),
    energyBolt: choices.find((x) => x.ability.startsWith("energy-bolt-"))?.ability.slice(12),
  };
}
export function createAstralConstruct(
  s: Classic,
  points: number,
  choices: readonly Choice[],
  boosted: boolean,
  operationId: string,
  clock: { encounterId: string; round: number; version: number; order: { characterId: string }[] },
) {
  if (
    points < 1 ||
    points > 17 ||
    points % 2 !== 1 ||
    (boosted && !activeThirdFeat(s, "boost-construct"))
  )
    return null;
  const profile = astralConstructProfile((points + 1) / 2, choices, boosted);
  if (!profile || !clock.order.length) return null;
  return {
    summonId: operationId,
    creatureId: "srd35-astral-construct-" + profile.level,
    creatureRevision: 1,
    spellId: "srd35-power-astral-construct",
    encounterId: clock.encounterId,
    expiresRound: clock.round + 1 + (s.details?.psionics?.manifesterLevel ?? 0),
    readyVersion: clock.version + clock.order.length,
    hitPoints: profile.hitPoints,
    maximumHitPoints: profile.hitPoints,
    quantity: 1,
    astral: { level: profile.level, choices: [...choices], boosted },
  };
}
