import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicConditionState } from "./dnd35-conditions";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 },
  id = z.string().min(1).max(128);
const milestones: Record<number, string[]> = {
  1: ["bonus-feat", "flurry-of-blows", "unarmed-strike", "ac-bonus"],
  2: ["evasion"],
  3: ["still-mind", "fast-movement"],
  4: ["ki-strike", "slow-fall"],
  5: ["purity-of-body"],
  7: ["wholeness-of-body"],
  9: ["improved-evasion"],
  11: ["diamond-body", "greater-flurry"],
  12: ["abundant-step"],
  13: ["diamond-soul"],
  15: ["quivering-palm"],
  17: ["timeless-body", "tongue-of-sun-and-moon"],
  19: ["empty-body"],
  20: ["perfect-self"],
};
const choices: Record<number, string[]> = {
  1: ["improved-grapple", "stunning-fist"],
  2: ["combat-reflexes", "deflect-arrows"],
  6: ["improved-disarm", "improved-trip"],
};
export function monkProfile(level: number, size = "medium") {
  if (
    !Number.isInteger(level) ||
    level < 1 ||
    level > 20 ||
    !["small", "medium", "large"].includes(size)
  )
    return null;
  const bab = Math.floor((level * 3) / 4),
    save = 2 + Math.floor(level / 2),
    idx = Math.floor(level / 4); // table bands start at 4,8,12,16,20
  const damage = {
    small: ["1d4", "1d6", "1d8", "1d10", "2d6", "2d8"],
    medium: ["1d6", "1d8", "1d10", "2d6", "2d8", "2d10"],
    large: ["1d8", "2d6", "2d8", "3d6", "3d8", "4d8"],
  }[size as "small"];
  const attacks = Array.from({ length: Math.max(1, Math.ceil(bab / 5)) }, (_, i) => bab - 5 * i);
  const penalty = level < 5 ? 2 : level < 9 ? 1 : 0,
    flurry = [...Array(level >= 11 ? 2 : 1).fill(bab), ...attacks].map((n) => n - penalty);
  return {
    level,
    hitDie: 8,
    baseAttack: bab,
    fortitude: save,
    reflex: save,
    will: save,
    unarmedDamage: damage[idx],
    attacks,
    flurry,
    acBonus: Math.floor(level / 5),
    speedBonus: Math.floor(level / 3) * 10,
    slowFall: level < 4 ? 0 : level >= 20 ? null : Math.floor(level / 2) * 10,
    healing: level >= 7 ? 2 * level : 0,
    spellResistance: level >= 13 ? level + 10 : 0,
    kiTags: [
      ...(level >= 4 ? ["magic"] : []),
      ...(level >= 10 ? ["lawful"] : []),
      ...(level >= 16 ? ["adamantine"] : []),
    ],
  };
}
export function verifiedMonk(s: Classic) {
  const b = s.details?.monk,
    rows = s.details?.advancement?.classLevels?.filter((c) => c.classId === "monk") ?? [];
  return b && rows.length === 1 && rows[0].level === b.level ? b : null;
}
const unencumbered = (s: Classic) => {
  const b = verifiedMonk(s);
  return !!b && b.armor === "none" && !b.shield && b.load === "light";
};
export function monkArmorBonus(s: Classic, wis: number, helpless = false) {
  const b = verifiedMonk(s);
  return b && unencumbered(s) && !helpless ? Math.floor(b.level / 5) + Math.max(0, wis) : 0;
}
export function monkSpeedBonus(s: Classic) {
  const b = verifiedMonk(s);
  return b && unencumbered(s) ? Math.floor(b.level / 3) * 10 : 0;
}
export function monkEvasion(s: Classic, helpless: boolean) {
  const b = verifiedMonk(s);
  return b && !helpless && ["none", "light"].includes(b.armor)
    ? b.level >= 9
      ? 2
      : b.level >= 2
        ? 1
        : 0
    : 0;
}
export function monkEnchantmentSave(s: Classic, school?: string) {
  const b = verifiedMonk(s);
  return b && b.level >= 3 && school === "enchantment" ? 2 : 0;
}
export function monkSpellResistance(s: Classic) {
  const b = verifiedMonk(s);
  return b && b.level >= 13 ? 10 + b.level : 0;
}
export function monkDamageReduction(s: Classic, tags: ReadonlySet<string>) {
  return (verifiedMonk(s)?.level ?? 0) >= 20 && !tags.has("magic") ? 10 : 0;
}
export function monkAttackProfile(
  s: Classic,
  attackId: string,
): NonNullable<NonNullable<NonNullable<Classic["details"]>["combat"]>["attacks"]>[number] | null {
  const b = verifiedMonk(s),
    size = s.details?.identity?.size ?? "medium";
  if (
    !b ||
    !["monk-unarmed", "monk-unarmed-nonlethal", "monk-flurry", "monk-flurry-nonlethal"].includes(
      attackId,
    )
  )
    return null;
  const p = monkProfile(b.level, size);
  if (!p) return null;
  const flurry = attackId.startsWith("monk-flurry");
  if (flurry && !unencumbered(s)) return null;
  const str = Math.floor(
    (s.abilityScores.str +
      (s.details?.abilities?.inherent?.str ?? 0) +
      (s.details?.abilities?.temporary?.str ?? 0) -
      (s.details?.abilities?.damage?.str ?? 0) -
      (s.details?.abilities?.drain?.str ?? 0) -
      10) /
      2,
  );
  const sizeBonus = size === "small" ? 1 : size === "large" ? -1 : 0;
  return {
    id: attackId,
    label: flurry ? "Flurry of blows" : "Unarmed strike",
    mode: "melee" as const,
    attackBonuses: (flurry ? p.flurry : p.attacks).map((x) => x + str + sizeBonus),
    damage: p.unarmedDamage + (str >= 0 ? "+" : "") + str,
    damageType: ["bludgeoning"],
    damageBypassTags: p.kiTags,
    nonlethal: attackId.endsWith("-nonlethal"),
    criticalThreatMinimum: 20,
    criticalMultiplier: 2,
    wielding: "one-handed" as const,
  };
}
export const monkCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum([
    "advance",
    "gear",
    "alignment",
    "choose-feat",
    "recover",
    "heal",
    "abundant-step",
    "empty-body",
    "end-empty-body",
  ]),
  armor: z.enum(["none", "light", "medium", "heavy"]).optional(),
  shield: z.boolean().optional(),
  load: z.enum(["light", "medium", "heavy"]).optional(),
  alignment: z.enum(["lg", "ng", "cg", "ln", "n", "cn", "le", "ne", "ce"]).optional(),
  bonusLevel: z.union([z.literal(1), z.literal(2), z.literal(6)]).optional(),
  featId: id.optional(),
  amount: z.number().int().positive().optional(),
  gameDay: z.number().int().positive().optional(),
  restConfirmed: z.literal(true).optional(),
  destination: id.optional(),
  destinationConfirmed: z.literal(true).optional(),
  rounds: z.number().int().positive().optional(),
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
export function updateMonk(raw: unknown, command: unknown, clock?: Clock) {
  const a = characterSheetSchema.safeParse(raw),
    q = monkCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    d = s.details,
    b = verifiedMonk(s),
    cmd = q.data;
  if (!d || !d.identity?.alignment || (d.monk && !b)) return null;
  const active = clock?.status === "active",
    turn = ["heal", "abundant-step", "empty-body", "end-empty-body"].includes(cmd.action);
  if (
    active
      ? !turn ||
        clock.encounterId !== cmd.encounterId ||
        clock.version !== cmd.encounterVersion ||
        clock.order[clock.turn]?.characterId !== cmd.characterId
      : !!cmd.encounterId || !!cmd.encounterVersion
  )
    return null;
  if (cmd.action === "advance") {
    if (
      !["lg", "ln", "le"].includes(d.identity.alignment) ||
      d.conditions?.length ||
      d.combat?.concentration ||
      (!b &&
        (d.advancement?.classLevels?.length ||
          d.advancement?.racialHitDice ||
          s.experience !== 0 ||
          d.spellcasting?.length))
    )
      return null;
    const level = (b?.level ?? 0) + 1,
      p = monkProfile(level, d.identity.size ?? "medium"),
      old = b ? monkProfile(b.level, d.identity.size ?? "medium") : null,
      xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (!p || xp === null || s.experience < xp) return null;
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 8 : 5) + Math.floor((s.abilityScores.con - 10) / 2));
    const result = characterSheetSchema.safeParse({
      ...s,
      details: {
        ...d,
        monk: {
          ...b,
          level,
          originalCreatureType: b?.originalCreatureType ?? d.identity.creatureTypeId,
        },
        identity: { ...d.identity, ...(level === 20 ? { creatureTypeId: "outsider" } : {}) },
        skillRulesMode: "core-class",
        advancement: {
          ...d.advancement,
          classLevels: [{ classId: "monk", level, hitDie: 8 }],
          skillAllocationLevel: level,
          skillAllocationClassId: "monk",
          unspentSkillPoints:
            (d.advancement?.unspentSkillPoints ?? 0) +
            Math.max(1, 4 + Math.floor((s.abilityScores.int - 10) / 2)) * (level === 1 ? 4 : 1),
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
            "club",
            "crossbow-light",
            "crossbow-heavy",
            "dagger",
            "handaxe",
            "javelin",
            "kama",
            "nunchaku",
            "quarterstaff",
            "sai",
            "shuriken",
            "siangham",
            "sling",
          ],
          armorIds: [],
          shieldIds: [],
        },
        feats: [
          ...(d.feats ?? []),
          ...(level === 1 &&
          !(d.feats ?? []).some(
            (f) => f.featId.replace(/^srd35-feat-/, "") === "improved-unarmed-strike",
          )
            ? [{ featId: "improved-unarmed-strike", sourceId: "monk" }]
            : []),
        ],
        features: [
          ...(d.features ?? []),
          ...(milestones[level] ?? []).map((f) => ({
            featureId: "srd35-monk-" + f,
            sourceId: "monk",
            category: "class",
          })),
        ],
      },
    });
    return result.success ? result.data : null;
  }
  if (!b) return null;
  let next = { ...b },
    details = { ...d };
  if (cmd.action === "gear") {
    if (cmd.armor === undefined || cmd.shield === undefined || cmd.load === undefined) return null;
    next = { ...b, armor: cmd.armor, shield: cmd.shield, load: cmd.load };
  } else if (cmd.action === "alignment") {
    if (!cmd.alignment) return null;
    details = { ...d, identity: { ...d.identity, alignment: cmd.alignment } };
  } else if (cmd.action === "choose-feat") {
    if (
      !cmd.bonusLevel ||
      b.level < cmd.bonusLevel ||
      !cmd.featId ||
      !choices[cmd.bonusLevel]?.includes(cmd.featId) ||
      b.bonusChoices.includes(cmd.bonusLevel) ||
      (d.feats ?? []).some((f) => f.featId.replace(/^srd35-feat-/, "") === cmd.featId)
    )
      return null;
    next = { ...b, bonusChoices: [...b.bonusChoices, cmd.bonusLevel] };
    details = { ...d, feats: [...(d.feats ?? []), { featId: cmd.featId, sourceId: "monk" }] };
  } else if (cmd.action === "recover") {
    if (
      !cmd.restConfirmed ||
      !cmd.gameDay ||
      cmd.gameDay <= (b.lastRecoveryDay ?? 0) ||
      b.emptyBody
    )
      return null;
    next = {
      ...b,
      healingUsed: 0,
      stepUsed: false,
      emptyRoundsUsed: 0,
      lastRecoveryDay: cmd.gameDay,
    };
  } else if (cmd.action === "heal") {
    const hp = d.combat?.hitPoints;
    if (
      b.level < 7 ||
      !cmd.amount ||
      !hp ||
      hp.current === undefined ||
      hp.maximum === undefined ||
      hp.current <= 0 ||
      !classicConditionState(s).canAttack ||
      cmd.amount > hp.maximum - hp.current ||
      cmd.amount > 2 * b.level - b.healingUsed
    )
      return null;
    next = { ...b, healingUsed: b.healingUsed + cmd.amount };
    details = {
      ...d,
      combat: { ...d.combat, hitPoints: { ...hp, current: hp.current + cmd.amount } },
    };
  } else if (cmd.action === "abundant-step") {
    if (
      b.level < 12 ||
      b.stepUsed ||
      !cmd.destination ||
      !cmd.destinationConfirmed ||
      !classicConditionState(s).canAttack
    )
      return null;
    next = { ...b, stepUsed: true };
  } else if (cmd.action === "empty-body") {
    if (
      !active ||
      !clock ||
      b.level < 19 ||
      b.emptyBody ||
      !cmd.rounds ||
      cmd.rounds > b.level - b.emptyRoundsUsed ||
      !classicConditionState(s).canAttack
    )
      return null;
    next = {
      ...b,
      emptyRoundsUsed: b.emptyRoundsUsed + cmd.rounds,
      emptyBody: { encounterId: clock.encounterId, expiresRound: clock.round + cmd.rounds },
    };
    details = {
      ...d,
      conditions: [
        ...(d.conditions ?? []),
        {
          conditionId: "incorporeal",
          sourceId: "monk-empty-body",
          managedCondition: true,
          roundsRemaining: cmd.rounds,
          spellEncounterId: clock.encounterId,
          spellExpiresRound: clock.round + cmd.rounds,
        },
      ],
    };
  } else if (cmd.action === "end-empty-body") {
    if (!b.emptyBody) return null;
    next = { ...b, emptyBody: undefined };
    details = {
      ...d,
      conditions: (d.conditions ?? []).filter((c) => c.sourceId !== "monk-empty-body"),
    };
  } else return null;
  const result = characterSheetSchema.safeParse({ ...s, details: { ...details, monk: next } });
  return result.success ? result.data : null;
}
export function expireMonk(
  raw: unknown,
  encounterId: string | null,
  round: number,
  ended: boolean,
) {
  const a = characterSheetSchema.safeParse(raw);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35) return null;
  const b = verifiedMonk(a.data),
    state = b?.emptyBody;
  if (
    !b ||
    !state ||
    (encounterId !== null && state.encounterId !== encounterId) ||
    (!ended && round < state.expiresRound)
  )
    return null;
  return characterSheetSchema.parse({
    ...a.data,
    details: {
      ...a.data.details,
      monk: { ...b, emptyBody: undefined },
      conditions: (a.data.details?.conditions ?? []).filter(
        (c) => c.sourceId !== "monk-empty-body",
      ),
    },
  });
}
const source = {
  key: "revised-srd-35-core-classes",
  locator: "Classes I: Monk",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
export const monkCatalog = [
  ...Object.values(milestones)
    .flat()
    .map((id) =>
      d20EntitySchema.parse({
        schemaVersion: 1,
        kind: "feature",
        id: "srd35-monk-" + id,
        revision: 1,
        ruleset: pin,
        name: id.replace(/-/g, " "),
        metadata: { visibility: "catalog", tags: ["monk", id, "srd35"], source },
        data: {},
      }),
    ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "monk",
    revision: 1,
    ruleset: pin,
    name: "Monk",
    summary:
      "Lawful martial artist with unarmed flurry, Wisdom defense and disciplined supernatural abilities.",
    metadata: { visibility: "catalog", tags: ["monk", "unarmed", "flurry", "srd35"], source },
    data: {
      category: "base",
      adjudication: "reference",
      maximumClassLevel: 20,
      hitDie: 8,
      keyAbilities: ["str", "dex", "wis"],
      skillPoints: { perLevel: 4, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = monkProfile(i + 1)!;
        return {
          level: p.level,
          grants: (milestones[p.level] ?? []).map((id) => ({
            kind: "feature",
            id: "srd35-monk-" + id,
            revision: 1,
            ruleset: pin,
          })),
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            "ac-bonus": p.acBonus,
            "speed-bonus": p.speedBonus,
          },
          resources: [
            { id: "wholeness-of-body", maximum: p.healing, reset: "day" },
            { id: "empty-body", maximum: p.level >= 19 ? p.level : 0, reset: "day" },
          ],
        };
      }),
    },
  }),
];
