import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicConditionState } from "./dnd35-conditions";
import { d20EntitySchema } from "@/shared/d20/entities";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
export const barbarianSkills = [
  "climb",
  "craft",
  "handle-animal",
  "intimidate",
  "jump",
  "listen",
  "ride",
  "survival",
  "swim",
] as const;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
export function barbarianProfile(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  return {
    level,
    hitDie: 12,
    baseAttack: level,
    fortitude: 2 + Math.floor(level / 2),
    reflex: Math.floor(level / 3),
    will: Math.floor(level / 3),
    rageUses: 1 + Math.floor(level / 4),
    rageAbility: level === 20 ? 8 : level >= 11 ? 6 : 4,
    rageWill: level === 20 ? 4 : level >= 11 ? 3 : 2,
    trapSense: Math.floor(level / 3),
    damageReduction: level < 7 ? 0 : 1 + Math.floor((level - 7) / 3),
    uncannyDodge: level >= 2,
    improvedUncannyDodge: level >= 5,
    indomitableWill: level >= 14,
    tireless: level >= 17,
  };
}
export function verifiedBarbarian(sheet: Classic) {
  const b = sheet.details?.barbarian,
    rows = sheet.details?.advancement?.classLevels?.filter((c) => c.classId === "barbarian") ?? [];
  return b && rows.length === 1 && rows[0].level === b.level ? b : null;
}
export const barbarianCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  action: z.enum(["advance", "rage-start", "rage-end", "recover", "literacy", "gear", "alignment"]),
  alignment: z.enum(["lg", "ng", "cg", "ln", "n", "cn", "le", "ne", "ce"]).optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
  gameDay: z.number().int().positive().optional(),
  restConfirmed: z.literal(true).optional(),
  armor: z.enum(["none", "light", "medium", "heavy"]).optional(),
  load: z.enum(["light", "medium", "heavy", "overloaded"]).optional(),
});
type Clock = {
  encounterId: string;
  version: number;
  round: number;
  status: string;
  order: { characterId: string }[];
  turn: number;
};
const lawful = (s: Classic) => ["lg", "ln", "le"].includes(s.details?.identity?.alignment ?? "");
export function barbarianRage(sheet: Classic) {
  const b = verifiedBarbarian(sheet);
  return b && !lawful(sheet) ? b.rage : undefined;
}
export function barbarianAbilityBonus(sheet: Classic, ability: string) {
  return ability === "str" || ability === "con" ? (barbarianRage(sheet)?.abilityBonus ?? 0) : 0;
}
export function barbarianDamageReduction(sheet: Classic) {
  const b = verifiedBarbarian(sheet);
  return b ? (barbarianProfile(b.level)?.damageReduction ?? 0) : 0;
}
export function barbarianTrapSense(sheet: Classic) {
  const b = verifiedBarbarian(sheet);
  return b ? (barbarianProfile(b.level)?.trapSense ?? 0) : 0;
}
export function barbarianUncannyDodge(sheet: Classic) {
  const b = verifiedBarbarian(sheet);
  return !!b && b.level >= 2;
}
export function barbarianFlankable(sheet: Classic, rogueLevels: number) {
  const b = verifiedBarbarian(sheet);
  return !b || b.level < 5 || rogueLevels >= b.level + 4;
}
export function barbarianEnchantmentSave(sheet: Classic) {
  const b = verifiedBarbarian(sheet);
  return b && b.level >= 14 && barbarianRage(sheet) ? 4 : 0;
}
export function barbarianFastMovement(sheet: Classic) {
  const b = verifiedBarbarian(sheet);
  return b && b.armor !== "heavy" && ["light", "medium"].includes(b.load) ? 10 : 0;
}
const milestoneFeatures: Record<number, string[]> = {
  1: ["fast-movement", "illiteracy", "rage"],
  2: ["uncanny-dodge"],
  3: ["trap-sense"],
  5: ["improved-uncanny-dodge"],
  7: ["damage-reduction"],
  11: ["greater-rage"],
  14: ["indomitable-will"],
  17: ["tireless-rage"],
  20: ["mighty-rage"],
};
function finishRage(
  sheet: Classic,
  b: NonNullable<ReturnType<typeof verifiedBarbarian>>,
  ended: boolean,
) {
  const rage = b.rage,
    d = sheet.details,
    hp = d?.combat?.hitPoints;
  if (!rage || hp?.current === undefined || hp.maximum === undefined) return null;
  const conditions = (d?.conditions ?? []).filter((c) => c.sourceId !== "barbarian-rage-fatigue");
  if (!ended && b.level < 17)
    conditions.push({
      conditionId: "fatigued",
      sourceId: "barbarian-rage-fatigue",
      managedCondition: true,
      spellEncounterId: rage.encounterId,
      permanent: false,
    });
  const result = characterSheetSchema.safeParse({
    ...sheet,
    details: {
      ...d,
      barbarian: { ...b, rage: undefined },
      conditions,
      combat: {
        ...d?.combat,
        hitPoints: {
          ...hp,
          maximum: Math.max(1, hp.maximum - rage.hpBonus),
          current: Math.max(-99999, hp.current - rage.hpBonus),
        },
      },
    },
  });
  return result.success ? result.data : null;
}
export function expireBarbarianRage(
  raw: unknown,
  encounterId: string | null,
  round: number,
  ended: boolean,
  turnCharacterId?: string,
  characterId?: string,
) {
  const a = characterSheetSchema.safeParse(raw);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35) return null;
  const sheet = a.data,
    b = verifiedBarbarian(sheet);
  if (!b) return null;
  if (
    b.rage &&
    (encounterId === null || b.rage.encounterId === encounterId) &&
    (ended || lawful(sheet) || (round >= b.rage.expiresRound && turnCharacterId === characterId))
  )
    return finishRage(sheet, b, ended);
  if (ended && sheet.details?.conditions?.some((c) => c.sourceId === "barbarian-rage-fatigue")) {
    const s = characterSheetSchema.safeParse({
      ...sheet,
      details: {
        ...sheet.details,
        conditions: sheet.details.conditions.filter((c) => c.sourceId !== "barbarian-rage-fatigue"),
      },
    });
    return s.success ? s.data : null;
  }
  return null;
}
export function updateBarbarian(raw: unknown, command: unknown, clock?: Clock) {
  const a = characterSheetSchema.safeParse(raw),
    q = barbarianCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const sheet = a.data,
    d = sheet.details,
    b = verifiedBarbarian(sheet),
    cmd = q.data;
  if (d?.barbarian && !b) return null;
  if (cmd.action === "advance") {
    if (
      clock?.status === "active" ||
      lawful(sheet) ||
      !d?.identity?.alignment ||
      d?.conditions?.length ||
      d?.combat?.concentration
    )
      return null;
    const classes = d?.advancement?.classLevels ?? [];
    if (
      !b &&
      (classes.length ||
        d?.advancement?.racialHitDice ||
        sheet.experience !== 0 ||
        d?.spellcasting?.length)
    )
      return null;
    const level = (b?.level ?? 0) + 1,
      p = barbarianProfile(level),
      old = b ? barbarianProfile(b.level) : null;
    const total =
      classes.reduce((n, c) => n + c.level, 0) +
      (d?.advancement?.racialHitDice ?? 0) +
      (d?.advancement?.levelAdjustment ?? 0) +
      1;
    const xp = classicMinimumExperience(total);
    if (!p || xp === null || sheet.experience < xp) return null;
    const hp = d?.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 12 : 7) + Math.floor((sheet.abilityScores.con - 10) / 2));
    const out = characterSheetSchema.safeParse({
      ...sheet,
      details: {
        ...d,
        barbarian: {
          ...b,
          level,
          literacy: b?.literacy ?? false,
          usedRages: b?.usedRages ?? 0,
          armor: b?.armor ?? "none",
          load: b?.load ?? "light",
        },
        skillRulesMode: "core-class",
        advancement: {
          ...d.advancement,
          classLevels: [
            ...classes.filter((c) => c.classId !== "barbarian"),
            { classId: "barbarian", level, hitDie: 12 },
          ],
          skillAllocationLevel: total,
          skillAllocationClassId: "barbarian",
          unspentSkillPoints:
            (d.advancement?.unspentSkillPoints ?? 0) +
            Math.max(1, 4 + Math.floor((sheet.abilityScores.int - 10) / 2)) * (level === 1 ? 4 : 1),
        },
        combat: {
          ...d.combat,
          hitPoints: {
            ...hp,
            maximum: (hp?.maximum ?? 0) + gain,
            current: (hp?.current ?? 0) + gain,
          },
          baseAttackBonus: (d.combat?.baseAttackBonus ?? 0) + 1,
          savingThrows: {
            ...d.combat?.savingThrows,
            ...Object.fromEntries(
              (["fortitude", "reflex", "will"] as const).map((k) => [
                k,
                {
                  ...d.combat?.savingThrows?.[k],
                  base: (d.combat?.savingThrows?.[k]?.base ?? 0) + p[k] - (old?.[k] ?? 0),
                },
              ]),
            ),
          },
        },
        proficiencies: {
          ...d.proficiencies,
          weaponIds: [...new Set([...(d.proficiencies?.weaponIds ?? []), "simple", "martial"])],
          armorIds: [...new Set([...(d.proficiencies?.armorIds ?? []), "light", "medium"])],
          shieldIds: [
            ...new Set([
              ...(d.proficiencies?.shieldIds ?? []),
              "light-shield",
              "heavy-shield",
              "buckler",
            ]),
          ],
        },
        features: [
          ...(d.features ?? []),
          ...(milestoneFeatures[level] ?? []).map((f) => ({
            featureId: "srd35-barbarian-" + f,
            sourceId: "barbarian",
            category: "class",
          })),
        ],
      },
    });
    return out.success ? out.data : null;
  }
  if (!b || !d) return null;
  let next: typeof b = { ...b },
    details = d;
  if (cmd.action === "alignment") {
    if (clock?.status === "active" || !cmd.alignment || b.rage) return null;
    details = { ...d, identity: { ...d.identity, alignment: cmd.alignment } };
  } else if (cmd.action === "literacy") {
    if (clock?.status === "active" || b.literacy || (d.advancement?.unspentSkillPoints ?? 0) < 2)
      return null;
    next = { ...b, literacy: true };
    details = {
      ...d,
      advancement: {
        ...d.advancement,
        unspentSkillPoints: (d.advancement?.unspentSkillPoints ?? 0) - 2,
      },
    };
  } else if (cmd.action === "gear") {
    if (clock?.status === "active" || !cmd.armor || !cmd.load) return null;
    next = { ...b, armor: cmd.armor, load: cmd.load };
  } else if (cmd.action === "recover") {
    if (
      clock?.status === "active" ||
      !cmd.restConfirmed ||
      !cmd.gameDay ||
      cmd.gameDay <= (b.lastRecoveryDay ?? 0) ||
      b.rage
    )
      return null;
    next = { ...b, usedRages: 0, lastRecoveryDay: cmd.gameDay };
  } else {
    if (
      !clock ||
      clock.status !== "active" ||
      clock.encounterId !== cmd.encounterId ||
      clock.version !== cmd.encounterVersion ||
      clock.order[clock.turn]?.characterId !== cmd.characterId
    )
      return null;
    if (cmd.action === "rage-end") return finishRage(sheet, b, false);
    const p = barbarianProfile(b.level),
      hp = d.combat?.hitPoints,
      state = classicConditionState(sheet);
    if (
      !p ||
      lawful(sheet) ||
      b.rage ||
      b.lastRageEncounter === clock.encounterId ||
      b.usedRages >= p.rageUses ||
      !state.canAttack ||
      state.has("fatigued", "exhausted") ||
      d.combat?.concentration ||
      hp?.current === undefined ||
      hp.maximum === undefined ||
      hp.current <= 0
    )
      return null;
    const con =
      sheet.abilityScores.con +
      (d.abilities?.inherent?.con ?? 0) +
      (d.abilities?.temporary?.con ?? 0) -
      (d.abilities?.damage?.con ?? 0) -
      (d.abilities?.drain?.con ?? 0);
    const hpBonus =
      (p.rageAbility / 2) *
      ((d.advancement?.classLevels ?? []).reduce((n, c) => n + c.level, 0) +
        (d.advancement?.racialHitDice ?? 0));
    next = {
      ...b,
      usedRages: b.usedRages + 1,
      lastRageEncounter: clock.encounterId,
      rage: {
        encounterId: clock.encounterId,
        expiresRound: clock.round + Math.max(1, 3 + Math.floor((con + p.rageAbility - 10) / 2)),
        abilityBonus: p.rageAbility as 4 | 6 | 8,
        willBonus: p.rageWill,
        hpBonus,
      },
    };
    details = {
      ...d,
      combat: {
        ...d.combat,
        hitPoints: { ...hp, current: hp.current + hpBonus, maximum: hp.maximum + hpBonus },
      },
    };
  }
  const result = characterSheetSchema.safeParse({
    ...sheet,
    details: { ...details, barbarian: next },
  });
  return result.success ? result.data : null;
}
const source = {
  key: "revised-srd-35-core-classes",
  locator: "Classes I: Barbarian",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
export const barbarianCatalog = [
  ...Object.values(milestoneFeatures)
    .flat()
    .map((id) =>
      d20EntitySchema.parse({
        schemaVersion: 1,
        kind: "feature",
        id: "srd35-barbarian-" + id,
        revision: 1,
        ruleset: pin,
        name: id.replace(/-/g, " "),
        metadata: { visibility: "catalog", tags: ["barbarian", id, "srd35"], source },
        data: {},
      }),
    ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "barbarian",
    revision: 1,
    ruleset: pin,
    name: "Barbarian",
    summary: "Nonlawful martial class with rage, uncanny dodge, mobility and damage reduction.",
    metadata: { visibility: "catalog", tags: ["barbarian", "rage", "srd35"], source },
    data: {
      category: "base",
      adjudication: "reference",
      maximumClassLevel: 20,
      hitDie: 12,
      keyAbilities: ["str", "con"],
      skillPoints: { perLevel: 4, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = barbarianProfile(i + 1)!;
        return {
          level: p.level,
          grants: (milestoneFeatures[p.level] ?? []).map((id) => ({
            kind: "feature",
            id: "srd35-barbarian-" + id,
            revision: 1,
            ruleset: pin,
          })),
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            "rage-uses": p.rageUses,
            "trap-sense": p.trapSense,
            "damage-reduction": p.damageReduction,
          },
          resources: [{ id: "rage", maximum: p.rageUses, reset: "day" }],
        };
      }),
    },
  }),
];
