import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicSkillPointBudget } from "./dnd35-skills";
import { classicConditionState } from "./dnd35-conditions";
import { availablePowerPoints, spendPowerPoints } from "./dnd35-weapon-properties";
import { d20EntitySchema } from "@/shared/d20/entities";
import powerData from "./dnd35-psionic-powers.json";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Clock = {
  status: string;
  encounterId?: string;
  version?: number;
  round?: number;
  order?: { characterId: string }[];
  turn?: number;
};
const points = [
  2, 6, 11, 17, 25, 35, 46, 58, 72, 88, 106, 126, 147, 170, 195, 221, 250, 280, 311, 343,
];
const powers: Record<string, { school: string; lists: Record<string, number>; xp: boolean }> =
  powerData;
const id = z.string().min(1).max(128);
export function wilderProfile(level: number, cha: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20 || !Number.isInteger(cha) || cha < 0)
    return null;
  const bonusPoints = Math.floor((Math.max(0, Math.floor((cha - 10) / 2)) * level) / 2);
  return {
    level,
    hitDie: 6,
    baseAttack: Math.floor((level * 3) / 4),
    fortitude: Math.floor(level / 3),
    reflex: Math.floor(level / 3),
    will: 2 + Math.floor(level / 2),
    basePoints: points[level - 1],
    bonusPoints,
    maximumPoints: points[level - 1] + bonusPoints,
    powersKnown: 1 + Math.floor(level / 2),
    maximumPowerLevel: Math.min(9, Math.max(1, Math.floor(level / 2))),
    wildSurge: level >= 3 ? 2 + Math.floor((level - 3) / 4) : 1,
    eludeTouch: level >= 2,
    euphoria: level >= 20 ? 3 : level >= 12 ? 2 : level >= 4 ? 1 : 0,
    volatileMind: level >= 5 ? 1 + Math.floor((level - 5) / 4) : 0,
  };
}
export function verifiedWilder(s: Classic) {
  const w = s.details?.wilder,
    rows = s.details?.advancement?.classLevels?.filter((x) => x.classId === "wilder") ?? [];
  return w &&
    rows.length === 1 &&
    rows[0].level === w.level &&
    s.details?.psionics?.manifesterLevel === w.level &&
    s.details.psionics.ability === "cha"
    ? w
    : null;
}
export function wilderPowerLevel(powerId: string, expanded = false) {
  const p = Object.prototype.hasOwnProperty.call(powers, powerId) ? powers[powerId] : undefined;
  return p ? (expanded ? Math.min(...Object.values(p.lists)) : (p.lists.wilder ?? null)) : null;
}
export function wilderEuphoria(s: Classic) {
  return verifiedWilder(s)?.euphoria?.bonus ?? 0;
}
export function wilderEnervated(s: Classic) {
  return !!verifiedWilder(s)?.enervation;
}
export function wilderVolatileCost(s: Classic, powerId: string) {
  const w = verifiedWilder(s),
    p = w && wilderProfile(w.level, s.abilityScores.cha);
  return p && !w?.volatileLowered && powers[powerId]?.school === "telepathy" ? p.volatileMind : 0;
}
// The surcharge is outside the normal manifester ceiling and never augments.
export function payVolatileMind(
  psi: NonNullable<NonNullable<Classic["details"]>["psionics"]>,
  cost: number,
  surcharge: number,
) {
  if (!Number.isInteger(cost) || cost < 1 || !Number.isInteger(surcharge) || surcharge < 0)
    return null;
  const available = availablePowerPoints(psi);
  if (cost > available) return null;
  return {
    psionics: spendPowerPoints(psi, Math.min(available, cost + surcharge)),
    failed: cost + surcharge > available,
  };
}
export const wilderCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum(["advance", "learn", "learn-expanded", "recover", "manifest", "lower-volatile"]),
  powerIds: z.array(id).min(1).max(11).optional(),
  powerId: id.optional(),
  points: z.number().int().min(1).max(200).optional(),
  surge: z.number().int().min(1).max(6).optional(),
  metapsionic: z.enum(["empower-power", "maximize-power"]).optional(),
  ability: z.enum(["str", "dex", "con", "int", "wis", "cha"]).optional(),
  confirmed: z.literal(true).optional(),
  gameDay: z.number().int().min(1).max(99999999).optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
export function updateWilder(
  raw: unknown,
  command: unknown,
  clock?: Clock,
  roll: (sides: number) => number = () => 1,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = wilderCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    d = s.details,
    c = q.data,
    w = verifiedWilder(s),
    psi = d?.psionics,
    active = clock?.status === "active";
  if (!d || (d.wilder && !w)) return null;
  if (
    active &&
    (!clock?.encounterId ||
      !clock.version ||
      !clock.order?.length ||
      clock.encounterId !== c.encounterId ||
      clock.version !== c.encounterVersion ||
      clock.order[clock.turn ?? -1]?.characterId !== c.characterId ||
      !["manifest", "lower-volatile"].includes(c.action))
  )
    return null;
  if (!active && (c.encounterId || c.encounterVersion || c.action === "lower-volatile" || c.surge))
    return null;
  const save = (details: Classic["details"]) => {
    const r = characterSheetSchema.safeParse({ ...s, details });
    return r.success ? r.data : null;
  };
  if (c.action === "advance") {
    if (
      (!w &&
        (d.advancement?.classLevels?.length ||
          d.advancement?.racialHitDice ||
          s.experience !== 0 ||
          d.spellcasting?.length ||
          psi?.powers?.length)) ||
      (w && d.advancement?.classLevels?.length !== 1) ||
      d.conditions?.length ||
      d.combat?.concentration ||
      d.combat?.permanentLevelLoss
    )
      return null;
    const level = (w?.level ?? 0) + 1,
      p = wilderProfile(level, s.abilityScores.cha),
      old = w ? wilderProfile(w.level, s.abilityScores.cha) : null,
      xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (!p || xp === null || s.experience < xp) return null;
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 6 : 4) + Math.floor((s.abilityScores.con - 10) / 2)),
      extra = w
        ? Math.max(0, (psi?.maximumPowerPoints ?? 0) - (old?.maximumPoints ?? 0))
        : Math.max(0, psi?.bonusPowerPoints ?? 0),
      maximum = p.maximumPoints + extra;
    return save({
      ...d,
      wilder: { ...w, level },
      psionics: {
        ability: "cha",
        manifesterLevel: level,
        maximumPowerPoints: maximum,
        currentPowerPoints: w
          ? Math.min(
              maximum,
              (psi?.currentPowerPoints ?? 0) +
                Math.max(0, maximum - (psi?.maximumPowerPoints ?? 0)),
            )
          : maximum,
        bonusPowerPoints: p.bonusPoints + extra,
        powers: psi?.powers ?? [],
        psionicFocus: !!psi?.psionicFocus,
      },
      skillRulesMode: "core-class",
      featRulesMode: d.featRulesMode ?? "derived",
      advancement: {
        ...d.advancement,
        classLevels: [{ classId: "wilder", level, hitDie: 6 }],
        skillAllocationLevel: level,
        skillAllocationClassId: "wilder",
        unspentSkillPoints:
          (d.advancement?.unspentSkillPoints ?? 0) +
          (classicSkillPointBudget(
            "wilder",
            Math.floor((s.abilityScores.int - 10) / 2),
            level === 1,
            ["human", "srd35-race-human"].includes(d.identity?.raceId ?? ""),
          ) ?? 0),
      },
      combat: {
        ...d.combat,
        armorClass: d.combat?.armorClass ?? {},
        hitPoints: {
          ...hp,
          current: (hp?.current ?? 0) + gain,
          maximum: (hp?.maximum ?? 0) + gain,
        },
        baseAttackBonus: (d.combat?.baseAttackBonus ?? 0) + p.baseAttack - (old?.baseAttack ?? 0),
        savingThrows: Object.fromEntries(
          (["fortitude", "reflex", "will"] as const).map((k) => [
            k,
            {
              ...d.combat?.savingThrows?.[k],
              base: (d.combat?.savingThrows?.[k]?.base ?? 0) + p[k] - (old?.[k] ?? 0),
            },
          ]),
        ),
      },
      proficiencies: {
        ...d.proficiencies,
        weaponIds: [...new Set([...(d.proficiencies?.weaponIds ?? []), "simple"])],
        armorIds: ["light"],
        shieldIds: ["buckler", "light-shield", "heavy-shield"],
      },
    });
  }
  if (!w || !psi) return null;
  const p = wilderProfile(w.level, s.abilityScores.cha)!;
  const learned = psi.powers ?? [],
    cha =
      s.abilityScores.cha +
      (d.abilities?.inherent?.cha ?? 0) +
      (d.abilities?.temporary?.cha ?? 0) -
      (d.abilities?.damage?.cha ?? 0) -
      (d.abilities?.drain?.cha ?? 0);
  const has = (feat: string) => d.feats?.some((x) => x.featId.replace(/^srd35-feat-/, "") === feat);
  if (c.action === "learn" || c.action === "learn-expanded") {
    const expanded = c.action === "learn-expanded";
    if (
      !c.powerIds ||
      new Set(c.powerIds).size !== c.powerIds.length ||
      (!expanded &&
        c.powerIds.length + learned.filter((x) => x.sourceId !== "expanded-knowledge").length >
          p.powersKnown) ||
      (expanded &&
        c.powerIds.length + learned.filter((x) => x.sourceId === "expanded-knowledge").length >
          (d.feats ?? []).filter(
            (x) => x.featId.replace(/^srd35-feat-/, "") === "expanded-knowledge",
          ).length)
    )
      return null;
    const newPowers = c.powerIds.map((powerId) => ({
      powerId,
      level: wilderPowerLevel(powerId, expanded),
      sourceId: expanded ? "expanded-knowledge" : "wilder",
    }));
    if (
      newPowers.some(
        (x) =>
          x.level === null ||
          x.level > p.maximumPowerLevel ||
          (expanded && x.level >= p.maximumPowerLevel) ||
          cha < 10 + x.level ||
          learned.some((y) => y.powerId === x.powerId),
      )
    )
      return null;
    return save({
      ...d,
      psionics: {
        ...psi,
        powers: [...learned, ...newPowers.map((x) => ({ ...x, level: x.level ?? 0 }))],
      },
    });
  }
  if (c.action === "recover") {
    if (!c.confirmed || !c.gameDay || c.gameDay <= (w.lastRecoveryDay ?? 0)) return null;
    return save({
      ...d,
      wilder: {
        ...w,
        lastRecoveryDay: c.gameDay,
        enervation: undefined,
        euphoria: undefined,
        volatileLowered: undefined,
      },
      psionics: {
        ...psi,
        currentPowerPoints: psi.maximumPowerPoints,
        temporaryPowerPoints: 0,
        temporaryPowerExpiry: undefined,
        psionicFocus: false,
      },
    });
  }
  const count = clock?.order?.length ?? 0,
    version = clock?.version ?? 0,
    encounterId = clock?.encounterId,
    condition = classicConditionState(s);
  if (condition.blocked || w.enervation || (d.combat?.hitPoints?.current ?? 0) <= 0) return null;
  if (c.action === "lower-volatile") {
    if (!c.confirmed || !p.volatileMind || !encounterId || w.volatileLowered) return null;
    return save({
      ...d,
      wilder: { ...w, volatileLowered: { encounterId, expiresVersion: version + count } },
    });
  }
  if (c.action !== "manifest" || !c.confirmed || !c.powerId || !c.points) return null;
  const power = powers[c.powerId],
    known = learned.find((x) => x.powerId === c.powerId),
    surge = c.surge ?? 0;
  if (
    !known ||
    !power ||
    power.xp ||
    cha < 10 + known.level ||
    surge > p.wildSurge ||
    c.points > p.level + surge ||
    !["srd35-power-body-adjustment", "srd35-power-body-purification"].includes(c.powerId)
  )
    return null;
  const meta = c.metapsionic === "empower-power" ? 2 : c.metapsionic === "maximize-power" ? 4 : 0;
  if (c.metapsionic && (!has(c.metapsionic) || !psi.psionicFocus)) return null;
  const cost = c.points - surge,
    baseCost = c.points - meta;
  if (cost < 5 + meta || cost > availablePowerPoints(psi) || baseCost < 5) return null;
  let next = { ...d },
    spent = spendPowerPoints(psi, cost);
  if (c.powerId === "srd35-power-body-purification") {
    if (!c.ability || c.metapsionic) return null;
    next = {
      ...next,
      abilities: {
        ...d.abilities,
        damage: {
          ...d.abilities?.damage,
          [c.ability]: Math.max(0, (d.abilities?.damage?.[c.ability] ?? 0) - (baseCost - 3)),
        },
      },
    };
  } else {
    if ((baseCost - 5) % 2 !== 0) return null;
    const hp = d.combat?.hitPoints;
    if (!hp || hp.current === undefined || !hp.maximum) return null;
    let amount = 0;
    for (let i = 0; i < 1 + (baseCost - 5) / 2; i++) {
      const n = c.metapsionic === "maximize-power" ? 12 : roll(12);
      if (!Number.isInteger(n) || n < 1 || n > 12) return null;
      amount += n;
    }
    if (c.metapsionic === "empower-power") amount = Math.floor(amount * 1.5);
    next = {
      ...next,
      combat: {
        ...d.combat,
        hitPoints: {
          ...hp,
          current: Math.min(hp.maximum, hp.current + amount),
          nonlethal: Math.max(0, (hp.nonlethal ?? 0) - amount),
        },
      },
    };
  }
  let state = { ...w };
  if (surge && encounterId) {
    const n = roll(100);
    if (!Number.isInteger(n) || n < 1 || n > 100) return null;
    const enervated = n <= surge * 5,
      pointsLost = enervated ? Math.min(w.level, availablePowerPoints(spent)) : 0;
    if (enervated) {
      spent = spendPowerPoints(spent, pointsLost);
      state = { ...state, enervation: { encounterId, expiresVersion: version + count + 1 } };
    } else if (p.euphoria)
      state = {
        ...state,
        euphoria: {
          encounterId,
          expiresVersion: Math.max(w.euphoria?.expiresVersion ?? 0, version + surge * count),
          bonus: p.euphoria,
        },
      };
    state = { ...state, lastSurge: { intensity: surge, roll: n, enervated, pointsLost } };
  }
  return save({
    ...next,
    wilder: state,
    psionics: { ...spent, psionicFocus: !!spent.psionicFocus && !meta },
  });
}
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const source = {
  key: "revised-srd-35-psionic-classes",
  locator: "PsionicClasses: Wilder",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
const features = [
  "wild-surge",
  "psychic-enervation",
  "elude-touch",
  "surging-euphoria",
  "volatile-mind",
];
const refs = features.map((x) => ({
  kind: "feature",
  id: "srd35-wilder-" + x,
  revision: 1,
  ruleset: pin,
}));
export const wilderCatalog = [
  ...refs.map((r, i) =>
    d20EntitySchema.parse({
      schemaVersion: 1,
      ...r,
      name: features[i]
        .split("-")
        .map((x) => x[0].toUpperCase() + x.slice(1))
        .join(" "),
      metadata: { visibility: "catalog", tags: ["wilder", "psionic", features[i]], source },
      data: {},
    }),
  ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "wilder",
    revision: 1,
    ruleset: pin,
    name: "Wilder",
    summary:
      "Charisma-based psionic manifester whose emotional surges increase power at the risk of enervation.",
    metadata: { visibility: "catalog", tags: ["wilder", "psionic", "wild-surge"], source },
    data: {
      category: "base",
      maximumClassLevel: 20,
      adjudication: "reference",
      hitDie: 6,
      keyAbilities: ["cha", "con"],
      skillPoints: { perLevel: 4, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      casting: [{ tradition: "psionic", ability: "cha", mode: "spontaneous", maximumRank: 9 }],
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = wilderProfile(i + 1, 10)!;
        return {
          level: p.level,
          grants: refs.filter((_, j) => [1, 1, 2, 4, 5][j] === p.level),
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            "power-points": p.basePoints,
            "powers-known": p.powersKnown,
            "max-power-level": p.maximumPowerLevel,
            "wild-surge": p.wildSurge,
            "surging-euphoria": p.euphoria,
            "volatile-mind": p.volatileMind,
          },
        };
      }),
    },
  }),
];
