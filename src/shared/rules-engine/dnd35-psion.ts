import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { psionDisciplines, psicrystalPersonalities } from "@/shared/schemas/dnd35-psion";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicSkill, classicSkillPointBudget } from "./dnd35-skills";
import { d20EntitySchema } from "@/shared/d20/entities";
import powers from "./dnd35-psionic-powers.json";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Discipline = (typeof psionDisciplines)[number];
type Power = { school: string; lists: Record<string, number>; xp: boolean; variable: boolean };
const powerCatalog: Record<string, Power> = powers;
const basePoints = [
  2, 6, 11, 17, 25, 35, 46, 58, 72, 88, 106, 126, 147, 170, 195, 221, 250, 280, 311, 343,
];
const known = [3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 22, 24, 25, 27, 28, 30, 31, 33, 34, 36];
const featLevels = [1, 5, 10, 15, 20];
const id = z.string().min(1).max(128);
const normal = (s: string) => s.replace(/^srd35-feat-/, "");
export function psionProfile(level: number, intelligence: number) {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > 20 ||
    !Number.isInteger(intelligence) ||
    intelligence < 0
  )
    return null;
  const bonus = Math.floor((Math.max(0, Math.floor((intelligence - 10) / 2)) * level) / 2);
  return {
    level,
    hitDie: 4,
    baseAttack: Math.floor(level / 2),
    fortitude: Math.floor(level / 3),
    reflex: Math.floor(level / 3),
    will: 2 + Math.floor(level / 2),
    basePoints: basePoints[level - 1],
    bonusPoints: bonus,
    maximumPoints: basePoints[level - 1] + bonus,
    powersKnown: known[level - 1],
    maximumPowerLevel: Math.min(9, Math.ceil(level / 2)),
    bonusFeats: featLevels.filter((n) => n <= level),
  };
}
export function verifiedPsion(s: Classic) {
  const b = s.details?.psion,
    rows = s.details?.advancement?.classLevels?.filter((c) => c.classId === "psion") ?? [];
  return b &&
    rows.length === 1 &&
    rows[0].level === b.level &&
    s.details?.psionics?.manifesterLevel === b.level &&
    s.details.psionics.disciplines?.length === 1 &&
    s.details.psionics.disciplines[0] === b.discipline
    ? b
    : null;
}
export function psionPowerLevel(powerId: string, discipline: Discipline, expanded = false) {
  const p = Object.prototype.hasOwnProperty.call(powerCatalog, powerId)
    ? powerCatalog[powerId]
    : undefined;
  return p
    ? expanded
      ? Math.min(...Object.values(p.lists))
      : (p.lists.psion ?? p.lists[discipline] ?? null)
    : null;
}
export function psicrystalProfile(s: Classic) {
  const b = verifiedPsion(s),
    c = b?.psicrystal,
    hp = s.details?.combat?.hitPoints?.maximum;
  if (!b || !c || !hp) return null;
  const n = Math.floor((b.level - 1) / 2),
    day = b.lastRecoveryDay ?? 0;
  return {
    maximumHp: Math.max(1, Math.floor(hp / 2)),
    naturalArmor: n,
    intelligence: 6 + n,
    improvedEvasion: true,
    sightedFeet: 40,
    landSpeed: c.propulsionDay !== undefined && c.propulsionDay === day ? 30 : 0,
    climbSpeed: c.propulsionDay !== undefined && c.propulsionDay === day ? 20 : 0,
    flySpeed: c.flightDay !== undefined && c.flightDay === day ? 50 : 0,
    telepathy: c.distanceFeet <= 5280,
    sharePowers: c.distanceFeet <= 5,
    touchDelivery: b.level >= 3,
    speech: b.level >= 5,
    flight: b.level >= 9,
    powerResistance: b.level >= 11 ? b.level + 5 : 0,
    sightLink: b.level >= 13,
    channelPower: b.level >= 15,
  };
}
const personalityModifiers: Record<string, string> = {
  artiste: "skill.craft",
  bully: "skill.intimidate",
  coward: "skill.hide",
  friendly: "skill.diplomacy",
  hero: "save.fortitude",
  liar: "skill.bluff",
  meticulous: "skill.search",
  nimble: "initiative",
  observant: "skill.spot",
  poised: "skill.balance",
  resolved: "save.will",
  "single-minded": "skill.concentration",
  sneaky: "skill.move-silently",
  sympathetic: "skill.sense-motive",
};
export function psicrystalBonuses(s: Classic, key: string) {
  const b = verifiedPsion(s),
    c = b?.psicrystal;
  if (!c || c.currentHp <= 0 || c.distanceFeet > 5280) return {};
  const target =
    c.personality === "sage" ? "skill." + c.knowledgeSkill : personalityModifiers[c.personality];
  const bonus =
    key === target || (c.personality === "artiste" && key.startsWith("skill.craft-"))
      ? key.startsWith("skill.")
        ? 3
        : 2
      : 0;
  const alert =
    c.distanceFeet <= 5 &&
    ["skill.listen", "skill.spot"].includes(key) &&
    !s.details?.feats?.some((f) => normal(f.featId) === "alertness")
      ? 2
      : 0;
  return {
    ...(bonus ? { psicrystalPersonality: bonus } : {}),
    ...(alert ? { psicrystalAlertness: alert } : {}),
  };
}
export const psionCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum([
    "advance",
    "learn",
    "choose-feat",
    "recover",
    "manifest",
    "create-crystal",
    "crystal-distance",
    "crystal-injury",
    "crystal-propel",
    "crystal-flight",
    "crystal-sight",
  ]),
  discipline: z.enum(psionDisciplines).optional(),
  powerIds: z.array(id).min(1).max(36).optional(),
  powerId: id.optional(),
  metapsionic: z.enum(["empower-power", "maximize-power"]).optional(),
  points: z.number().int().min(1).max(100).optional(),
  featId: id.optional(),
  bonusLevel: z.number().int().min(1).max(20).optional(),
  confirmed: z.literal(true).optional(),
  gameDay: z.number().int().min(1).max(99999999).optional(),
  personality: z.enum(psicrystalPersonalities).optional(),
  knowledgeSkill: id.optional(),
  language: id.optional(),
  distanceFeet: z.number().int().min(0).max(1000000).optional(),
  ability: z.enum(["str", "dex", "con", "int", "wis", "cha"]).optional(),
  damage: z.number().int().min(1).max(1000000).optional(),
  location: id.optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
const reviewedFeats = new Set([
  "psicrystal-affinity",
  "psionic-talent",
  "combat-manifestation",
  "expanded-knowledge",
  "psicrystal-containment",
  "extend-power",
  "empower-power",
  "maximize-power",
  "quicken-power",
  "enlarge-power",
  "widen-power",
  "twin-power",
  "unconditional-power",
  "psionic-body",
]);
export function updatePsion(
  raw: unknown,
  command: unknown,
  clock?: { status: string },
  roll: (sides: number) => number = () => 1,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = psionCommandSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !q.success ||
    clock?.status === "active" ||
    q.data.encounterId ||
    q.data.encounterVersion
  )
    return null;
  const s = a.data,
    d = s.details,
    c = q.data,
    b = verifiedPsion(s);
  if (!d || (d.psion && !b)) return null;
  const psi = d.psionics,
    int = s.abilityScores.int;
  const effectiveInt = Math.max(
    0,
    int +
      (d.abilities?.inherent?.int ?? 0) +
      (d.abilities?.temporary?.int ?? 0) -
      (d.abilities?.damage?.int ?? 0) -
      (d.abilities?.drain?.int ?? 0),
  );
  const incapacitated =
    (d.combat?.hitPoints?.current ?? 1) <= 0 ||
    effectiveInt <= 0 ||
    (d.combat?.hitPoints?.nonlethal ?? 0) > (d.combat?.hitPoints?.current ?? 1);
  if (c.action === "manifest" && incapacitated) return null;
  const save = (details: Classic["details"]) => {
    const r = characterSheetSchema.safeParse({ ...s, details });
    return r.success ? r.data : null;
  };
  if (c.action === "advance") {
    if (
      (!b &&
        (d.advancement?.classLevels?.length ||
          d.advancement?.racialHitDice ||
          s.experience !== 0 ||
          d.spellcasting?.length ||
          psi?.powers?.length)) ||
      (b && d.advancement?.classLevels?.length !== 1) ||
      d.conditions?.length ||
      d.combat?.concentration
    )
      return null;
    const discipline = b?.discipline ?? c.discipline,
      level = (b?.level ?? 0) + 1,
      p = psionProfile(level, int),
      old = b ? psionProfile(b.level, int) : null,
      xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (
      !discipline ||
      (c.discipline && c.discipline !== discipline) ||
      !p ||
      xp === null ||
      s.experience < xp
    )
      return null;
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 4 : 3) + Math.floor((s.abilityScores.con - 10) / 2)),
      extra = b ? Math.max(0, (psi?.maximumPowerPoints ?? 0) - (old?.maximumPoints ?? 0)) : 0;
    const max = p.maximumPoints + extra,
      current = b
        ? Math.min(
            max,
            (psi?.currentPowerPoints ?? 0) + Math.max(0, max - (psi?.maximumPowerPoints ?? 0)),
          )
        : max;
    return save({
      ...d,
      psion: { ...b, level, discipline, bonusChoices: b?.bonusChoices ?? [] },
      psionics: {
        ...psi,
        ability: "int",
        manifesterLevel: level,
        disciplines: [discipline],
        maximumPowerPoints: max,
        bonusPowerPoints: p.bonusPoints + extra,
        currentPowerPoints: current,
        psionicFocus: current > 0 && !!psi?.psionicFocus,
        powers: psi?.powers ?? [],
      },
      skillRulesMode: "core-class",
      featRulesMode: d.featRulesMode ?? "derived",
      advancement: {
        ...d.advancement,
        classLevels: [{ classId: "psion", level, hitDie: 4 }],
        skillAllocationLevel: level,
        skillAllocationClassId: "psion",
        unspentSkillPoints:
          (d.advancement?.unspentSkillPoints ?? 0) +
          (classicSkillPointBudget(
            "psion",
            Math.floor((int - 10) / 2),
            level === 1,
            ["human", "srd35-race-human"].includes(d.identity?.raceId ?? ""),
          ) ?? 0),
      },
      combat: {
        ...d.combat,
        armorClass: d.combat?.armorClass ?? {},
        hitPoints: {
          ...hp,
          maximum: (hp?.maximum ?? 0) + gain,
          current: (hp?.current ?? 0) + gain,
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
        weaponIds: [
          ...new Set([
            ...(d.proficiencies?.weaponIds ?? []),
            "club",
            "dagger",
            "crossbow-heavy",
            "crossbow-light",
            "quarterstaff",
            "shortspear",
          ]),
        ],
        armorIds: d.proficiencies?.armorIds ?? [],
        shieldIds: d.proficiencies?.shieldIds ?? [],
      },
    });
  }
  if (!b || !psi) return null;
  const p = psionProfile(b.level, int)!;
  const learned = psi.powers ?? [];
  const has = (f: string) => d.feats?.some((x) => normal(x.featId) === f);
  const update = (psion: typeof b = b, psionics = psi) => save({ ...d, psion, psionics });
  if (c.action === "learn") {
    if (
      !c.powerIds ||
      new Set(c.powerIds).size !== c.powerIds.length ||
      learned.filter((x) => x.sourceId !== "expanded-knowledge").length + c.powerIds.length >
        p.powersKnown
    )
      return null;
    const add = c.powerIds.map((powerId) => ({
      powerId,
      level: psionPowerLevel(powerId, b.discipline),
      sourceId: "psion",
    }));
    if (
      add.some(
        (x) =>
          x.level === null ||
          x.level > p.maximumPowerLevel ||
          int < 10 + x.level ||
          learned.some((y) => y.powerId === x.powerId),
      )
    )
      return null;
    return update(b, {
      ...psi,
      powers: [...learned, ...add.map((x) => ({ ...x, level: x.level ?? 0 }))],
    });
  }
  if (c.action === "choose-feat") {
    const f = normal(c.featId ?? "");
    if (
      !c.bonusLevel ||
      !p.bonusFeats.includes(c.bonusLevel) ||
      b.bonusChoices.some((x) => x.level === c.bonusLevel) ||
      !reviewedFeats.has(f) ||
      (has(f) && !["psionic-talent", "expanded-knowledge"].includes(f))
    )
      return null;
    if (f === "psicrystal-containment" && (!has("psicrystal-affinity") || b.level < 3)) return null;
    let next = psi;
    if (f === "expanded-knowledge") {
      const rank = c.powerId ? psionPowerLevel(c.powerId, b.discipline, true) : null;
      if (
        !c.powerId ||
        rank === null ||
        b.level < 3 ||
        rank >= p.maximumPowerLevel ||
        int < 10 + rank ||
        learned.some((x) => x.powerId === c.powerId)
      )
        return null;
      next = {
        ...psi,
        powers: [...learned, { powerId: c.powerId, level: rank, sourceId: "expanded-knowledge" }],
      };
    } else if (c.powerId) return null;
    if (f === "psionic-talent") {
      const n = 2 + (d.feats ?? []).filter((x) => normal(x.featId) === f).length;
      next = {
        ...psi,
        maximumPowerPoints: (psi.maximumPowerPoints ?? 0) + n,
        currentPowerPoints: (psi.currentPowerPoints ?? 0) + n,
        bonusPowerPoints: (psi.bonusPowerPoints ?? 0) + n,
      };
    }
    const psionicCategory = new Set([
      "psicrystal-affinity",
      "psicrystal-containment",
      "psionic-talent",
      "combat-manifestation",
      "expanded-knowledge",
      "psionic-body",
    ]);
    const hp = d.combat?.hitPoints;
    const hpGain =
      f === "psionic-body"
        ? 2 * (1 + (d.feats ?? []).filter((x) => psionicCategory.has(normal(x.featId))).length)
        : has("psionic-body") && psionicCategory.has(f)
          ? 2
          : 0;
    return save({
      ...d,
      ...(hpGain && hp
        ? {
            combat: {
              ...d.combat,
              hitPoints: {
                ...hp,
                maximum: (hp.maximum ?? 0) + hpGain,
                current: (hp.current ?? 0) + hpGain,
              },
            },
          }
        : {}),
      psion: {
        ...b,
        bonusChoices: [...b.bonusChoices, { level: c.bonusLevel, featId: f, choice: c.powerId }],
      },
      psionics: next,
      feats: [...(d.feats ?? []), { featId: f, choice: c.powerId, sourceId: "psion" }],
    });
  }
  if (c.action === "recover") {
    if (!c.confirmed || !c.gameDay || c.gameDay <= (b.lastRecoveryDay ?? 0)) return null;
    return update(
      { ...b, lastRecoveryDay: c.gameDay },
      { ...psi, currentPowerPoints: psi.maximumPowerPoints, psionicFocus: false },
    );
  }
  if (c.action === "manifest" && c.powerId === "srd35-power-body-purification") {
    const known = learned.find((x) => x.powerId === c.powerId);
    if (
      !c.confirmed ||
      !known ||
      effectiveInt < 10 + known.level ||
      !c.points ||
      c.points < 5 ||
      c.points > p.level ||
      c.points > (psi.currentPowerPoints ?? 0) ||
      !c.ability ||
      c.metapsionic ||
      d.conditions?.length
    )
      return null;
    const current = (psi.currentPowerPoints ?? 0) - c.points;
    return save({
      ...d,
      psionics: {
        ...psi,
        currentPowerPoints: current,
        psionicFocus: current > 0 && !!psi.psionicFocus,
      },
      abilities: {
        ...d.abilities,
        damage: {
          ...d.abilities?.damage,
          [c.ability]: Math.max(0, (d.abilities?.damage?.[c.ability] ?? 0) - (c.points - 3)),
        },
      },
    });
  }
  if (c.action === "manifest") {
    // Only reviewed effects execute, never reference-only powers.
    const surcharge =
      c.metapsionic === "empower-power" ? 2 : c.metapsionic === "maximize-power" ? 4 : 0;
    const baseCost = (c.points ?? 0) - surcharge;
    if (c.metapsionic && (!has(c.metapsionic) || !psi.psionicFocus)) return null;
    const known = learned.find((x) => x.powerId === c.powerId),
      power = c.powerId ? powerCatalog[c.powerId] : undefined;
    if (
      !c.confirmed ||
      !known ||
      !power ||
      power.xp ||
      effectiveInt < 10 + known.level ||
      c.powerId !== "srd35-power-body-adjustment" ||
      !c.points ||
      c.points > p.level ||
      c.points > (psi.currentPowerPoints ?? 0) ||
      baseCost < 5 ||
      (baseCost - 5) % 2 !== 0 ||
      d.conditions?.length
    )
      return null;
    const hp = d.combat?.hitPoints;
    if (!hp || hp.current === undefined || !hp.maximum || hp.current <= -10) return null;
    let amount = 0;
    for (let n = 0; n < 1 + (baseCost - 5) / 2; n++) {
      const die = c.metapsionic === "maximize-power" ? 12 : roll(12);
      if (!Number.isInteger(die) || die < 1 || die > 12) return null;
      amount += die;
    }
    if (c.metapsionic === "empower-power") amount = Math.floor(amount * 1.5);
    const current = (psi.currentPowerPoints ?? 0) - c.points;
    return save({
      ...d,
      psionics: {
        ...psi,
        currentPowerPoints: current,
        psionicFocus: current > 0 && !!psi.psionicFocus && !c.metapsionic,
      },
      combat: {
        ...d.combat,
        hitPoints: {
          ...hp,
          current: Math.min(hp.maximum, hp.current + amount),
          nonlethal: Math.max(0, (hp.nonlethal ?? 0) - amount),
          stable: hp.current + amount >= 0 ? undefined : hp.stable,
        },
      },
    });
  }
  if (c.action === "create-crystal") {
    const hp = d.combat?.hitPoints?.maximum;
    const k = c.knowledgeSkill ? classicSkill(c.knowledgeSkill) : null;
    if (
      !has("psicrystal-affinity") ||
      b.psicrystal ||
      !c.personality ||
      !c.language ||
      !d.identity?.languages?.includes(c.language) ||
      !hp ||
      (c.personality === "sage" &&
        (!k ||
          !k.key.startsWith("knowledge-") ||
          !s.skillRankHalves.some((x) => x.skillId === k.key && x.halves >= 2))) ||
      (c.personality !== "sage" && c.knowledgeSkill)
    )
      return null;
    return update({
      ...b,
      psicrystal: {
        personality: c.personality,
        knowledgeSkill: k?.key,
        language: c.language,
        distanceFeet: 0,
        currentHp: Math.max(1, Math.floor(hp / 2)),
      },
    });
  }
  const crystal = b.psicrystal,
    cp = psicrystalProfile(s);
  if (!crystal || !cp || !c.confirmed || crystal.currentHp <= 0) return null;
  if (c.action === "crystal-distance" && c.distanceFeet !== undefined)
    return update({
      ...b,
      psicrystal: { ...crystal, distanceFeet: c.distanceFeet, location: c.location },
    });
  if (c.action === "crystal-injury" && c.damage)
    return update({
      ...b,
      psicrystal: { ...crystal, currentHp: Math.max(0, crystal.currentHp - c.damage) },
    });
  if (c.action === "crystal-propel")
    return update({ ...b, psicrystal: { ...crystal, propulsionDay: b.lastRecoveryDay ?? 0 } });
  if (c.action === "crystal-flight" && cp.flight)
    return update({ ...b, psicrystal: { ...crystal, flightDay: b.lastRecoveryDay ?? 0 } });
  if (
    c.action === "crystal-sight" &&
    cp.sightLink &&
    crystal.location &&
    c.gameDay &&
    c.gameDay === (b.lastRecoveryDay ?? 0) &&
    crystal.lastSightDay !== c.gameDay
  )
    return update({ ...b, psicrystal: { ...crystal, lastSightDay: c.gameDay } });
  return null;
}
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const source = {
  key: "revised-srd-35-psionic-classes",
  locator: "PsionicClasses: Psion and Psicrystals",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
const feature = (id: string, name: string) =>
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "feature",
    id,
    revision: 1,
    ruleset: pin,
    name,
    metadata: { visibility: "catalog", tags: ["psion", "psionic", "srd35"], source },
    data: {},
  });
export const psionCatalog = [
  feature("srd35-psion-bonus-feat", "Psion bonus feat"),
  feature("srd35-psion-psicrystal", "Psicrystal abilities"),
  ...psionDisciplines.map((name) =>
    d20EntitySchema.parse({
      schemaVersion: 1,
      kind: "subclass",
      id: name,
      revision: 1,
      ruleset: pin,
      name: name[0].toUpperCase() + name.slice(1),
      metadata: { visibility: "catalog", tags: ["psion", "psionic", name], source },
      data: { category: "subclass", maximumClassLevel: 20, adjudication: "reference" },
    }),
  ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "psion",
    revision: 1,
    ruleset: pin,
    name: "Psion",
    summary:
      "Intelligence-based manifester with six disciplines, power points, and psionic bonus feats.",
    metadata: { visibility: "catalog", tags: ["psion", "psionic", "srd35"], source },
    data: {
      category: "base",
      maximumClassLevel: 20,
      adjudication: "reference",
      hitDie: 4,
      keyAbilities: ["int"],
      skillPoints: { perLevel: 2, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = psionProfile(i + 1, 10)!;
        return {
          level: p.level,
          grants: p.bonusFeats.includes(p.level)
            ? [{ kind: "feature", id: "srd35-psion-bonus-feat", revision: 1, ruleset: pin }]
            : [],
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            "power-points": p.basePoints,
            "powers-known": p.powersKnown,
            "max-power-level": p.maximumPowerLevel,
            "bonus-feats": p.bonusFeats.length,
          },
        };
      }),
    },
  }),
];
