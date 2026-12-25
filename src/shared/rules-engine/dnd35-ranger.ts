import { resolveCompanionSave } from "./dnd35-companion-combat";
import { paladinPathFeet } from "./dnd35-paladin";
import { classicConditionState } from "./dnd35-conditions";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import { rangerEnemies } from "@/shared/schemas/dnd35-ranger";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicCastingProfile } from "./dnd35-casting";
import { druidCompanionProfile } from "./dnd35-druid";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const milestones: Record<number, string[]> = {
  1: ["favored-enemy", "track", "wild-empathy"],
  2: ["combat-style"],
  3: ["endurance"],
  4: ["animal-companion", "divine-casting"],
  6: ["improved-combat-style"],
  7: ["woodland-stride"],
  8: ["swift-tracker"],
  9: ["evasion"],
  11: ["combat-style-mastery"],
  13: ["camouflage"],
  17: ["hide-in-plain-sight"],
};
export function rangerProfile(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  return {
    level,
    baseAttack: level,
    fortitude: 2 + Math.floor(level / 2),
    reflex: 2 + Math.floor(level / 2),
    will: Math.floor(level / 3),
    hitDie: 8,
    enemyCount: 1 + Math.floor(level / 5),
    enemyBonusBudget: 2 + 4 * Math.floor(level / 5),
    styleTier: level >= 11 ? 3 : level >= 6 ? 2 : level >= 2 ? 1 : 0,
    companionLevel: level >= 4 ? Math.floor(level / 2) : 0,
  };
}
export function verifiedRanger(s: Classic) {
  const b = s.details?.ranger,
    rows = s.details?.advancement?.classLevels?.filter((x) => x.classId === "ranger") ?? [];
  return b && rows.length === 1 && rows[0].level === b.level ? b : null;
}
export function rangerStyleFeats(s: Classic) {
  const b = verifiedRanger(s),
    p = b && rangerProfile(b.level);
  if (!b || !p || !b.style || !["none", "light"].includes(b.armor)) return [];
  return (
    b.style === "archery"
      ? ["rapid-shot", "manyshot", "improved-precise-shot"]
      : ["two-weapon-fighting", "improved-two-weapon-fighting", "greater-two-weapon-fighting"]
  ).slice(0, p.styleTier);
}
export function rangerFavoredEnemy(
  s: Classic,
  type: string | undefined,
  subtypes: readonly string[] = [],
) {
  const b = verifiedRanger(s);
  if (!b || !type) return 0;
  const keys =
    type === "humanoid" || type === "outsider" ? subtypes.map((x) => type + "-" + x) : [type];
  return Math.max(0, ...b.enemies.filter((x) => keys.includes(x.id)).map((x) => x.bonus));
}
export function rangerFavoredSkill(s: Classic, skill: string, target: Classic) {
  return ["bluff", "listen", "sense-motive", "spot", "survival"].includes(skill)
    ? rangerFavoredEnemy(
        s,
        target.details?.identity?.creatureTypeId,
        target.details?.identity?.subtypeIds,
      )
    : 0;
}
export function rangerEvasion(s: Classic, helpless: boolean) {
  const b = verifiedRanger(s);
  return b && b.level >= 9 && !helpless && ["none", "light"].includes(b.armor) ? 1 : 0;
}
export function rangerTerrain(
  s: Classic,
  context: {
    naturalTerrain?: boolean;
    magicalTerrain?: boolean;
    observed?: boolean;
    cover?: boolean;
    trackingSpeed?: "half" | "normal" | "double";
  },
) {
  const level = verifiedRanger(s)?.level ?? 0,
    natural = context.naturalTerrain && !context.magicalTerrain;
  return {
    normalMovement: level >= 7 && !!natural,
    hideAllowed:
      (context.cover || (level >= 13 && natural)) &&
      (!context.observed || (level >= 17 && natural)),
    trackingPenalty:
      context.trackingSpeed === "double"
        ? level >= 8
          ? -10
          : -20
        : context.trackingSpeed === "normal"
          ? level >= 8
            ? 0
            : -5
          : 0,
  };
}
export const rangerTrackContextSchema = z.strictObject({
  surface: z.enum(["very-soft", "soft", "firm", "hard"]),
  groupSize: z.number().int().min(1).max(1000),
  largestSize: z.enum([
    "fine",
    "diminutive",
    "tiny",
    "small",
    "medium",
    "large",
    "huge",
    "gargantuan",
    "colossal",
  ]),
  trailHours: z.number().int().min(0).max(10000).default(0),
  rainHours: z.number().int().min(0).max(10000).default(0),
  freshSnow: z.boolean().default(false),
  visibility: z.enum(["clear", "moonlight", "fog", "moonless"]).default("clear"),
  hiddenTrail: z.boolean().default(false),
  passWithoutTrace: z.boolean().default(false),
  indoors: z.boolean().default(false),
  previousFailure: z.boolean().default(false),
  retrySearchMinutes: z.number().int().nonnegative().default(0),
});
export function rangerTrackDifficulty(raw: unknown) {
  const q = rangerTrackContextSchema.safeParse(raw);
  if (!q.success || q.data.passWithoutTrace) return null;
  const c = q.data;
  if (c.previousFailure && c.retrySearchMinutes < (c.indoors ? 10 : 60)) return null;
  const dc =
    { "very-soft": 5, soft: 10, firm: 15, hard: 20 }[c.surface] +
    {
      fine: 8,
      diminutive: 4,
      tiny: 2,
      small: 1,
      medium: 0,
      large: -1,
      huge: -2,
      gargantuan: -4,
      colossal: -8,
    }[c.largestSize] -
    Math.floor(c.groupSize / 3) +
    Math.floor(c.trailHours / 24) +
    c.rainHours +
    (c.freshSnow ? 10 : 0) +
    { clear: 0, moonlight: 3, fog: 3, moonless: 6 }[c.visibility] +
    (c.hiddenTrail ? 5 : 0);
  return Math.max(0, dc);
}
const id = z.string().min(1).max(128);
export const rangerCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum([
    "advance",
    "gear",
    "companion",
    "release",
    "companion-trick",
    "companion-care",
    "companion-distance",
    "companion-damage",
    "companion-save",
    "position",
    "wilderness-move",
  ]),
  enemy: z.enum(rangerEnemies).optional(),
  increaseEnemy: z.enum(rangerEnemies).optional(),
  style: z.enum(["archery", "two-weapon"]).optional(),
  armor: z.enum(["none", "light", "medium", "heavy"]).optional(),
  formId: id.optional(),
  position: z
    .strictObject({
      x: z.number().int().min(-10000).max(10000),
      y: z.number().int().min(-10000).max(10000),
    })
    .optional(),
  path: z
    .array(
      z.strictObject({
        x: z.number().int().min(-10000).max(10000),
        y: z.number().int().min(-10000).max(10000),
      }),
    )
    .min(1)
    .max(40)
    .optional(),
  terrain: z
    .enum(["ordinary", "natural-undergrowth", "magical-undergrowth", "difficult"])
    .optional(),
  confirmed: z.literal(true).optional(),
  saveKind: z.enum(["fortitude", "reflex", "will"]).optional(),
  saveDc: z.number().int().min(1).max(1000).optional(),
  saveForHalf: z.boolean().optional(),
  enchantment: z.boolean().optional(),
  aquaticConfirmed: z.boolean().default(false),
  ceremonyConfirmed: z.literal(true).optional(),
  trick: id.optional(),
  careConfirmed: z.literal(true).optional(),
  gameDay: z.number().int().positive().optional(),
  amount: z.number().int().nonnegative().optional(),
  distanceFeet: z.number().int().min(0).max(10000).optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
type Clock = {
  status: string;
  encounterId: string;
  version: number;
  round: number;
  order: { characterId: string }[];
  turn: number;
};
export function updateRanger(
  raw: unknown,
  command: unknown,
  clock?: Clock,
  roll?: (sides: number) => number,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = rangerCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    d = s.details,
    b = verifiedRanger(s),
    c = q.data;
  if (!d || (d.ranger && !b)) return null;
  if (
    clock?.status === "active"
      ? !["companion-distance", "companion-damage", "companion-save", "wilderness-move"].includes(
          c.action,
        ) ||
        c.encounterId !== clock.encounterId ||
        c.encounterVersion !== clock.version ||
        clock.order[clock.turn]?.characterId !== c.characterId
      : !!c.encounterId || !!c.encounterVersion
  )
    return null;
  if (c.action === "advance") {
    if (
      d.conditions?.length ||
      d.combat?.concentration ||
      (!b &&
        (d.advancement?.classLevels?.length ||
          d.advancement?.racialHitDice ||
          s.experience !== 0 ||
          d.spellcasting?.length)) ||
      (b && d.advancement?.classLevels?.length !== 1)
    )
      return null;
    const level = (b?.level ?? 0) + 1,
      p = rangerProfile(level),
      old = b ? rangerProfile(b.level) : null,
      xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (!p || xp === null || s.experience < xp) return null;
    const enemies = (b?.enemies ?? []).map((x) => ({ ...x }));
    if (level === 1 || level % 5 === 0) {
      if (!c.enemy || enemies.some((x) => x.id === c.enemy)) return null;
      enemies.push({ id: c.enemy, bonus: 2 });
      if (level > 1) {
        const up = enemies.find((x) => x.id === c.increaseEnemy);
        if (!up) return null;
        up.bonus += 2;
      } else if (c.increaseEnemy) return null;
    } else if (c.enemy || c.increaseEnemy) return null;
    if (level === 2 ? !c.style : !!c.style) return null;
    const style = c.style ?? b?.style,
      hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 8 : 5) + Math.floor((s.abilityScores.con - 10) / 2)),
      source = d.spellcasting?.find((x) => x.sourceId === "ranger"),
      cast = classicCastingProfile(
        "ranger",
        level,
        s.abilityScores.wis + (d.abilities?.inherent?.wis ?? 0) - (d.abilities?.drain?.wis ?? 0),
      );
    if (!cast) return null;
    const companion = b?.companion,
      cp = companion && druidCompanionProfile(p.companionLevel, companion.creatureId, true);
    const bonusFeats = level === 1 ? ["track"] : level === 3 ? ["endurance"] : [];
    const result = characterSheetSchema.safeParse({
      ...s,
      details: {
        ...d,
        ranger: {
          ...b,
          level,
          enemies,
          style,
          ...(companion && cp
            ? {
                companion: {
                  ...companion,
                  maximumHp: cp.maximumHp,
                  currentHp: companion.currentHp
                    ? companion.currentHp + cp.maximumHp - companion.maximumHp
                    : 0,
                },
              }
            : {}),
        },
        skillRulesMode: "core-class",
        spellRulesMode: "core-class",
        advancement: {
          ...d.advancement,
          classLevels: [{ classId: "ranger", level, hitDie: 8 }],
          skillAllocationLevel: level,
          skillAllocationClassId: "ranger",
          unspentSkillPoints:
            (d.advancement?.unspentSkillPoints ?? 0) +
            Math.max(1, 6 + Math.floor((s.abilityScores.int - 10) / 2)) * (level === 1 ? 4 : 1),
        },
        combat: {
          ...d.combat,
          armorClass: d.combat?.armorClass ?? {},
          hitPoints: {
            ...hp,
            maximum: (hp?.maximum ?? 0) + gain,
            current: (hp?.current ?? 0) + gain,
          },
          baseAttackBonus: (d.combat?.baseAttackBonus ?? 0) + 1,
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
          weaponIds: ["simple", "martial"],
          armorIds: ["light"],
          shieldIds: ["buckler", "light-shield", "heavy-shield"],
        },
        feats: [
          ...(d.feats ?? []),
          ...bonusFeats
            .filter((x) => !(d.feats ?? []).some((f) => f.featId.replace(/^srd35-feat-/, "") === x))
            .map((featId) => ({ featId, sourceId: "ranger" })),
        ],
        features: [
          ...(d.features ?? []),
          ...(milestones[level] ?? []).map((f) => ({
            featureId: "srd35-ranger-" + f,
            sourceId: "ranger",
            category: "class",
          })),
        ],
        spellcasting:
          level < 4
            ? []
            : [
                {
                  ...source,
                  sourceId: "ranger",
                  tradition: "divine",
                  castingMode: "prepared",
                  ability: "wis",
                  casterLevel: cast.casterLevel,
                  slots: cast.slots.map((x) => ({
                    ...x,
                    used: source?.slots?.find((y) => y.level === x.level)?.used ?? 0,
                  })),
                  spells: source?.spells ?? [],
                },
              ],
      },
    });
    return result.success ? result.data : null;
  }
  if (!b) return null;
  let next = { ...b };
  if (c.action === "gear" && c.armor !== undefined) next = { ...b, armor: c.armor };
  else if (c.action === "position" && c.confirmed && c.position)
    next = { ...b, position: c.position };
  else if (c.action === "wilderness-move") {
    if (
      !c.confirmed ||
      !c.path ||
      !c.terrain ||
      !b.position ||
      !clock ||
      clock.status !== "active" ||
      (b.lastMove?.encounterId === clock.encounterId && b.lastMove.version === clock.version)
    )
      return null;
    const state = classicConditionState(s),
      base = d.combat?.speed?.land;
    if (base === undefined || !state.canAttack) return null;
    const difficult =
      c.terrain !== "ordinary" && !(c.terrain === "natural-undergrowth" && b.level >= 7);
    const feet = paladinPathFeet(b.position, c.path, difficult);
    if (feet === null || feet > Math.floor((base * state.speedPercent) / 100)) return null;
    next = {
      ...b,
      position: c.path[c.path.length - 1],
      lastMove: { encounterId: clock.encounterId, version: clock.version, feet },
    };
  } else {
    const old = b.companion,
      p = old && druidCompanionProfile(Math.floor(b.level / 2), old.creatureId, true);
    if (c.action === "companion") {
      if (b.level < 4 || !c.formId || !c.ceremonyConfirmed || (old && old.currentHp > 0))
        return null;
      const profile = druidCompanionProfile(Math.floor(b.level / 2), c.formId, c.aquaticConfirmed);
      if (!profile) return null;
      next.companion = {
        id: c.operationId,
        creatureId: c.formId,
        adjustment: profile.adjustment,
        currentHp: profile.maximumHp,
        maximumHp: profile.maximumHp,
        tricks: [],
        temporaryHp: 0,
        sharedEffects: [],
      };
    } else if (c.action === "release" && old) next.companion = undefined;
    else if (old && p) {
      if (
        c.action === "companion-trick" &&
        c.trick &&
        [
          "attack",
          "come",
          "defend",
          "down",
          "fetch",
          "guard",
          "heel",
          "perform",
          "seek",
          "stay",
          "track",
          "work",
        ].includes(c.trick) &&
        !old.tricks.includes(c.trick) &&
        old.tricks.length < p.bonusTricks
      )
        next.companion = { ...old, tricks: [...old.tricks, c.trick] };
      else if (
        c.action === "companion-care" &&
        c.careConfirmed &&
        c.gameDay &&
        c.gameDay > (old.lastCareDay ?? 0) &&
        c.amount &&
        old.currentHp &&
        c.amount <= old.maximumHp - old.currentHp
      )
        next.companion = { ...old, currentHp: old.currentHp + c.amount, lastCareDay: c.gameDay };
      else if (c.action === "companion-distance" && c.distanceFeet !== undefined)
        next.companion = {
          ...old,
          distanceFeet: c.distanceFeet,
          ...(c.distanceFeet > 5 ? { temporaryHp: 0, sharedEffects: [] } : {}),
        };
      else if (
        c.action === "companion-save" &&
        old.currentHp &&
        c.confirmed &&
        c.saveKind &&
        c.saveDc &&
        c.amount !== undefined &&
        roll
      ) {
        const pending = old.sharedEffects.filter(
          (e) => e.modifier?.statistic === "save." + c.saveKind,
        );
        const bonus = Math.max(0, ...pending.map((e) => e.modifier?.amount ?? 0));
        const save = resolveCompanionSave(
          Math.floor(b.level / 2),
          old.creatureId,
          c.saveKind,
          c.saveDc,
          c.amount,
          !!c.saveForHalf,
          !!c.enchantment,
          roll,
          bonus,
        );
        if (!save) return null;
        next = {
          ...b,
          lastCompanionSave: save,
          companion: {
            ...old,
            currentHp: Math.max(0, old.currentHp - Math.max(0, save.damage - old.temporaryHp)),
            temporaryHp: Math.max(0, old.temporaryHp - save.damage),
          },
        };
      } else if (c.action === "companion-damage" && c.amount && old.currentHp)
        next.companion = {
          ...old,
          currentHp: Math.max(0, old.currentHp - Math.max(0, c.amount - old.temporaryHp)),
          temporaryHp: Math.max(0, old.temporaryHp - c.amount),
        };
      else return null;
    } else return null;
  }
  const out = characterSheetSchema.safeParse({ ...s, details: { ...d, ranger: next } });
  return out.success ? out.data : null;
}
const source = {
  key: "revised-srd-35-core-classes",
  locator: "Classes II: Ranger",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
export const rangerCatalog = [
  ...Object.values(milestones)
    .flat()
    .map((id) =>
      d20EntitySchema.parse({
        schemaVersion: 1,
        kind: "feature",
        id: "srd35-ranger-" + id,
        revision: 1,
        ruleset: pin,
        name: id.replace(/-/g, " "),
        metadata: { visibility: "catalog", tags: ["ranger", id, "srd35"], source },
        data: {},
      }),
    ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "ranger",
    revision: 1,
    ruleset: pin,
    name: "Ranger",
    summary:
      "Wilderness warrior with favored enemies, archery or two-weapon combat, divine spells and animal companion.",
    metadata: {
      visibility: "catalog",
      tags: ["ranger", "favored-enemy", "archery", "tracking", "srd35"],
      source,
    },
    data: {
      category: "base",
      adjudication: "reference",
      maximumClassLevel: 20,
      hitDie: 8,
      keyAbilities: ["str", "dex", "wis"],
      skillPoints: { perLevel: 6, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = rangerProfile(i + 1)!;
        return {
          level: p.level,
          grants: (milestones[p.level] ?? []).map((id) => ({
            kind: "feature",
            id: "srd35-ranger-" + id,
            revision: 1,
            ruleset: pin,
          })),
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            "favored-enemies": p.enemyCount,
            "combat-style-tier": p.styleTier,
            "companion-level": p.companionLevel,
          },
        };
      }),
    },
  }),
];
