import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { mindBladeShapes, mindBladeProperties } from "@/shared/schemas/dnd35-soulknife";
import { classicSkillPointBudget } from "./dnd35-skills";
import { classicMinimumExperience } from "./dnd35-progression";
import { d20EntitySchema } from "@/shared/d20/entities";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Attack = NonNullable<
  NonNullable<NonNullable<Classic["details"]>["combat"]>["attacks"]
>[number];
const norm = (s: string) => s.replace(/^srd35-feat-/, "");
export function soulknifeProfile(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  return {
    level,
    hitDie: 10,
    baseAttack: Math.floor((level * 3) / 4),
    fortitude: Math.floor(level / 3),
    reflex: 2 + Math.floor(level / 2),
    will: 2 + Math.floor(level / 2),
    enhancement: Math.floor(level / 4),
    propertyBudget: Math.max(0, Math.floor((level - 2) / 4)),
    strikeDice: level < 3 ? 0 : 1 + Math.floor((level - 3) / 4),
    throwBlade: level >= 2,
    freeDraw: level >= 5,
    shapeBlade: level >= 5,
    bladewind: level >= 9,
    knifeToSoul: level >= 13,
    multipleThrow: level >= 17,
  };
}
export function verifiedSoulknife(s: Classic) {
  const b = s.details?.soulknife,
    rows = s.details?.advancement?.classLevels?.filter((x) => x.classId === "soulknife") ?? [];
  return b && rows.length === 1 && rows[0].level === b.level ? b : null;
}
const propertyCosts: Record<(typeof mindBladeProperties)[number], number> = {
  defending: 1,
  keen: 1,
  lucky: 1,
  "mighty-cleaving": 1,
  psychokinetic: 1,
  sundering: 1,
  vicious: 1,
  collision: 2,
  mindcrusher: 2,
  "psychokinetic-burst": 2,
  suppression: 2,
  wounding: 2,
  bodyfeeder: 3,
  mindfeeder: 3,
  soulbreaker: 3,
};
export function mindBladePropertyCost(properties: readonly (typeof mindBladeProperties)[number][]) {
  return new Set(properties).size === properties.length
    ? properties.reduce((n, x) => n + propertyCosts[x], 0)
    : null;
}
const ids = ["mind-blade", "mind-blade-throw", "mind-blade-offhand"];
export function isMindBlade(id: string) {
  return ids.includes(id);
}
const damageBySize: Record<string, Record<string, string>> = {
  shortsword: {
    fine: "1d2",
    diminutive: "1d3",
    tiny: "1d4",
    small: "1d4",
    medium: "1d6",
    large: "1d8",
    huge: "2d6",
    gargantuan: "3d6",
    colossal: "4d6",
  },
  longsword: {
    fine: "1d2",
    diminutive: "1d3",
    tiny: "1d4",
    small: "1d6",
    medium: "1d8",
    large: "2d6",
    huge: "3d6",
    gargantuan: "4d6",
    colossal: "6d6",
  },
  "bastard-sword": {
    fine: "1d3",
    diminutive: "1d4",
    tiny: "1d6",
    small: "1d8",
    medium: "1d10",
    large: "2d8",
    huge: "3d8",
    gargantuan: "4d8",
    colossal: "6d8",
  },
};
export function soulknifeAttackProfile(s: Classic, id: string): Attack | null {
  const b = verifiedSoulknife(s),
    p = b ? soulknifeProfile(b.level) : null;
  if (
    !b?.manifested ||
    !p ||
    !isMindBlade(id) ||
    (id === "mind-blade-throw" && !p.throwBlade) ||
    (id === "mind-blade-offhand" && b.shape !== "split")
  )
    return null;
  const d = s.details,
    shape = b.shape === "split" ? "shortsword" : b.shape,
    ranged = id === "mind-blade-throw",
    off = id === "mind-blade-offhand";
  const has = (f: string, choice?: string) =>
    d?.feats?.some(
      (x) =>
        norm(x.featId) === f && (!choice || x.choice?.replace(/^srd35-weapon-/, "") === choice),
    );
  const mod = (k: "str" | "dex") =>
    Math.floor(
      (s.abilityScores[k] +
        (d?.abilities?.inherent?.[k] ?? 0) +
        (d?.abilities?.temporary?.[k] ?? 0) -
        (d?.abilities?.damage?.[k] ?? 0) -
        (d?.abilities?.drain?.[k] ?? 0) -
        10) /
        2,
    );
  const wielding =
    shape === "shortsword"
      ? "light"
      : shape === "bastard-sword" && !has("exotic-weapon-proficiency", "sword-bastard")
        ? "two-handed"
        : "one-handed";
  const enhancement = Math.max(0, p.enhancement - (b.shape === "split" ? 1 : 0));
  const strength = mod("str"),
    attackAbility = ranged ? mod("dex") : strength;
  const sizeMod: Record<string, number> = {
    fine: 8,
    diminutive: 4,
    tiny: 2,
    small: 1,
    medium: 0,
    large: -1,
    huge: -2,
    gargantuan: -4,
    colossal: -8,
  };
  const bonus =
    p.baseAttack +
    attackAbility +
    enhancement +
    1 +
    Number(b.level >= 9) +
    (sizeMod[d?.identity?.size ?? "medium"] ?? 0);
  const baseDamage = damageBySize[shape]?.[d?.identity?.size ?? "medium"];
  if (!baseDamage) return null;
  const amount =
    enhancement +
    (off && strength > 0
      ? Math.floor(strength / 2)
      : wielding === "two-handed" && strength > 0 && !ranged
        ? Math.floor(strength * 1.5)
        : strength) +
    (b.properties.includes("collision") ? 5 : 0);
  const count = ranged && !p.multipleThrow ? 1 : Math.max(1, Math.ceil(p.baseAttack / 5));
  return {
    id,
    label: "Mind blade",
    mode: ranged ? "ranged" : "melee",
    attackBonuses: Array.from({ length: count }, (_, i) => bonus - i * 5),
    damage: baseDamage + (amount >= 0 ? "+" : "") + amount,
    damageType: [shape === "shortsword" ? "piercing" : "slashing"],
    criticalThreatMinimum: b.properties.includes("keen") ? 17 : 19,
    criticalMultiplier: 2,
    enhancement,
    weaponDefinitionId: "mind-blade",
    damageBypassTags: ["magic"],
    wielding,
    ...(ranged ? { rangeKind: "thrown", rangeIncrementFeet: 30 } : {}),
  };
}
const id = z.string().min(1).max(128);
export const soulknifeCommandSchema = z.strictObject({
  operationId: z.uuid(),
  characterId: id,
  expectedBranch: z.number().int().nonnegative(),
  expectedRevision: z.number().int().positive(),
  action: z.enum([
    "advance",
    "draw",
    "dismiss",
    "shape",
    "enhance",
    "charge",
    "null-field",
    "break-blade",
    "gear",
  ]),
  shape: z.enum(mindBladeShapes).optional(),
  armor: z.enum(["none", "light", "medium", "heavy"]).optional(),
  properties: z.array(z.enum(mindBladeProperties)).max(4).optional(),
  concentrationHours: z.number().int().min(0).max(100).optional(),
  ability: z.enum(["int", "wis", "cha"]).optional(),
  abilityDamage: z.number().int().min(0).max(5).optional(),
  confirmed: z.literal(true).optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
  nullSuppressed: z.literal(true).optional(),
});
type Clock = {
  status: string;
  encounterId?: string;
  version?: number;
  round?: number;
  order?: { characterId: string }[];
  turn?: number;
};
export function updateSoulknife(
  raw: unknown,
  command: unknown,
  clock?: Clock,
  roll: (sides: number) => number = () => 1,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = soulknifeCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    d = s.details,
    b = verifiedSoulknife(s),
    c = q.data,
    active = clock?.status === "active";
  if (!d || (d.soulknife && !b)) return null;
  if (
    active &&
    (!clock?.encounterId ||
      !clock.version ||
      !clock.round ||
      clock.encounterId !== c.encounterId ||
      clock.version !== c.encounterVersion ||
      (!["break-blade", "null-field"].includes(c.action) &&
        clock.order?.[clock.turn ?? -1]?.characterId !== c.characterId))
  )
    return null;
  if (!active && (c.encounterId || c.encounterVersion)) return null;
  const save = (details: Classic["details"]) => {
    const r = characterSheetSchema.safeParse({ ...s, details });
    return r.success ? r.data : null;
  };
  if (c.action === "advance") {
    if (
      active ||
      (!b &&
        (d.advancement?.classLevels?.length ||
          d.advancement?.racialHitDice ||
          s.experience !== 0 ||
          d.spellcasting?.length ||
          d.psionics?.powers?.length)) ||
      (b && d.advancement?.classLevels?.length !== 1) ||
      d.conditions?.length
    )
      return null;
    const level = (b?.level ?? 0) + 1,
      p = soulknifeProfile(level),
      old = b ? soulknifeProfile(b.level) : null,
      xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (!p || xp === null || s.experience < xp) return null;
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 10 : 6) + Math.floor((s.abilityScores.con - 10) / 2));
    const grants =
      level === 1
        ? ["wild-talent", "weapon-focus"]
        : level === 6
          ? ["speed-of-thought"]
          : level === 9
            ? ["greater-weapon-focus"]
            : [];
    const feats = [
      ...(d.feats ?? []),
      ...grants
        .filter(
          (f) =>
            !d.feats?.some(
              (x) =>
                norm(x.featId) === f && (!f.includes("weapon-focus") || x.choice === "mind-blade"),
            ),
        )
        .map((featId) => ({
          featId,
          sourceId: "soulknife",
          ...(featId.includes("weapon-focus") ? { choice: "mind-blade" } : {}),
        })),
    ];
    const psi = d.psionics,
      talent = level === 1 && !d.feats?.some((f) => norm(f.featId) === "wild-talent") ? 2 : 0;
    return save({
      ...d,
      soulknife: {
        ...b,
        level,
        armor: b?.armor ?? "none",
        shape: b?.shape ?? "shortsword",
        manifested: b?.manifested ?? false,
        properties: b?.properties ?? [],
      },
      feats,
      psionics: {
        ...psi,
        maximumPowerPoints: (psi?.maximumPowerPoints ?? 0) + talent,
        currentPowerPoints: (psi?.currentPowerPoints ?? 0) + talent,
        bonusPowerPoints: (psi?.bonusPowerPoints ?? 0) + talent,
      },
      skillRulesMode: "core-class",
      featRulesMode: d.featRulesMode ?? "derived",
      advancement: {
        ...d.advancement,
        classLevels: [{ classId: "soulknife", level, hitDie: 10 }],
        skillAllocationLevel: level,
        skillAllocationClassId: "soulknife",
        unspentSkillPoints:
          (d.advancement?.unspentSkillPoints ?? 0) +
          (classicSkillPointBudget(
            "soulknife",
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
        weaponIds: ["simple", "mind-blade"],
        armorIds: ["light"],
        shieldIds: ["buckler", "light-shield", "heavy-shield"],
      },
    });
  }
  if (!b) return null;
  const p = soulknifeProfile(b.level)!;
  const mark =
    active && clock?.encounterId && clock.round && clock.version
      ? { encounterId: clock.encounterId, round: clock.round, version: clock.version }
      : undefined;
  const moveSpent =
    !!mark &&
    b.lastMoveAction?.encounterId === mark.encounterId &&
    b.lastMoveAction.version === mark.version;
  const drawSpent =
    !!mark && b.lastDraw?.encounterId === mark.encounterId && b.lastDraw.round === mark.round;
  const set = (patch: Partial<typeof b>) => save({ ...d, soulknife: { ...b, ...patch } });
  if (c.action === "gear")
    return !active && c.confirmed && c.armor ? set({ armor: c.armor }) : null;
  if (c.action === "dismiss") return b.manifested ? set({ manifested: false }) : null;
  if (c.action === "break-blade")
    return c.confirmed && b.manifested ? set({ manifested: false }) : null;
  if (c.action === "enhance") {
    if (
      active ||
      !c.confirmed ||
      c.concentrationHours !== 8 ||
      !c.properties ||
      p.propertyBudget === 0
    )
      return null;
    const cost = mindBladePropertyCost(c.properties);
    return cost !== null && cost <= p.propertyBudget ? set({ properties: c.properties }) : null;
  }
  if (c.action === "null-field" || (c.action === "draw" && c.nullSuppressed)) {
    if (!mark || !c.confirmed || drawSpent || (c.action === "draw" && moveSpent)) return null;
    const n = roll(20);
    if (!Number.isInteger(n) || n < 1 || n > 20) return null;
    const wis = Math.floor((s.abilityScores.wis - 10) / 2),
      mod = (d.combat?.savingThrows?.will?.base ?? 0) + wis;
    const success = n === 20 || (n !== 1 && n + mod >= 20);
    return set({
      manifested: success,
      lastDraw: mark,
      ...(c.action === "draw" ? { lastMoveAction: mark } : {}),
      nullField: { encounterId: mark.encounterId, expiresRound: mark.round + b.level, success },
    });
  }
  if (c.action === "draw") {
    if (
      b.manifested ||
      drawSpent ||
      (!p.freeDraw && moveSpent) ||
      (b.nullField?.encounterId === mark?.encounterId && b.nullField && !b.nullField.success)
    )
      return null;
    return save({
      ...d,
      weaponDamage: d.weaponDamage?.filter((x) => x.key !== "mind-blade"),
      soulknife: {
        ...b,
        manifested: true,
        lastDraw: mark,
        ...(!p.freeDraw ? { lastMoveAction: mark } : {}),
      },
    });
  }
  if (c.action === "shape") {
    if (!p.shapeBlade || !b.manifested || !c.shape || moveSpent) return null;
    return set({ shape: c.shape, lastMoveAction: mark });
  }
  if (c.action === "charge") {
    const n = c.abilityDamage ?? 0;
    if (
      !p.strikeDice ||
      !b.manifested ||
      moveSpent ||
      b.charge ||
      n > p.strikeDice ||
      (n > 0 && (!p.knifeToSoul || !c.ability)) ||
      (n === 0 && c.ability)
    )
      return null;
    return set({
      charge: { dice: p.strikeDice - n, ability: c.ability, abilityDamage: n },
      lastMoveAction: mark,
    });
  }
  return null;
}
export function soulknifeStrikeEligible(target: Classic) {
  const type = target.details?.identity?.creatureTypeId?.replace(/^srd35-creature-type-/, "");
  return (
    !!type &&
    !["undead", "construct", "ooze", "vermin", "plant"].includes(type) &&
    target.abilityScores.int > 0 &&
    !target.details?.combat?.immunities?.some((x) => x.includes("mind-affecting"))
  );
}
export function soulknifeAfterAttack(s: Classic, attackId: string, consumed: boolean) {
  const b = verifiedSoulknife(s);
  if (!b || !isMindBlade(attackId) || (!consumed && attackId !== "mind-blade-throw")) return null;
  return characterSheetSchema.parse({
    ...s,
    details: {
      ...s.details,
      soulknife: {
        ...b,
        ...(attackId === "mind-blade-throw" ? { manifested: false } : {}),
        ...(consumed ? { charge: undefined } : {}),
      },
    },
  });
}
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const source = {
  key: "revised-srd-35-psionic-classes",
  locator: "PsionicClasses: Soulknife",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
const milestones: Record<string, number> = {
  "mind-blade": 1,
  "wild-talent": 1,
  "throw-mind-blade": 2,
  "psychic-strike": 3,
  "free-draw": 5,
  "shape-mind-blade": 5,
  "mind-blade-enhancement": 6,
  "speed-of-thought": 6,
  bladewind: 9,
  "greater-weapon-focus": 9,
  "knife-to-the-soul": 13,
  "multiple-throw": 17,
};
const ref = (k: string) => ({
  kind: "feature",
  id: "srd35-soulknife-" + k,
  revision: 1,
  ruleset: pin,
});
export const soulknifeCatalog = [
  ...Object.keys(milestones).map((k) =>
    d20EntitySchema.parse({
      schemaVersion: 1,
      ...ref(k),
      name: k
        .split("-")
        .map((x) => x[0].toUpperCase() + x.slice(1))
        .join(" "),
      metadata: { visibility: "catalog", tags: ["soulknife", "psionic", k], source },
      data: {},
    }),
  ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "soulknife",
    revision: 1,
    ruleset: pin,
    name: "Soulknife",
    summary:
      "Psionic warrior with a manifested mind blade, psychic strike, and weapon enhancements.",
    metadata: { visibility: "catalog", tags: ["soulknife", "psionic", "martial"], source },
    data: {
      category: "base",
      maximumClassLevel: 20,
      adjudication: "reference",
      hitDie: 10,
      keyAbilities: ["str", "dex", "con"],
      skillPoints: { perLevel: 4, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = soulknifeProfile(i + 1)!;
        return {
          level: p.level,
          grants: Object.keys(milestones)
            .filter((k) => milestones[k] === p.level)
            .map(ref),
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            "blade-enhancement": p.enhancement,
            "property-budget": p.propertyBudget,
            "psychic-strike-dice": p.strikeDice,
          },
        };
      }),
    },
  }),
];

export const bladewindSchema = z
  .strictObject({
    operationId: z.uuid(),
    characterId: id,
    expectedRevision: z.number().int().positive(),
    expectedBranch: z.number().int().nonnegative(),
    encounterId: z.uuid(),
    encounterVersion: z.number().int().positive(),
    confirmed: z.literal(true),
    targets: z
      .array(
        z.strictObject({
          characterId: id,
          revision: z.number().int().positive(),
          distanceFeet: z.number().int().min(1).max(5),
        }),
      )
      .min(1)
      .max(20),
  })
  .refine(
    (c) =>
      new Set(c.targets.map((t) => t.characterId)).size === c.targets.length &&
      !c.targets.some((t) => t.characterId === c.characterId),
  );

export function soulknifeSpeedBonus(s: Classic) {
  const b = verifiedSoulknife(s);
  return b &&
    b.level >= 6 &&
    b.armor !== "heavy" &&
    s.abilityScores.wis >= 13 &&
    s.details?.psionics?.psionicFocus
    ? 10
    : 0;
}
