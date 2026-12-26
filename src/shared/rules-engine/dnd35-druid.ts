import { activeSeventhEighth } from "./dnd35-feat-seventh-eighth";
import { colossalWildShape, gargantuanWildShape } from "./dnd35-feat-fourth-ten";
import { expireFamiliarEffects } from "./dnd35-sorcerer";
import { expirePaladinSharedEffects } from "./dnd35-paladin";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { d20EntitySchema } from "@/shared/d20/entities";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicCastingProfile } from "./dnd35-casting";
import { classicConditionState } from "./dnd35-conditions";
import rawForms from "./dnd35-druid-forms.json";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Form = {
  name: string;
  level: number;
  hitDice: number;
  hitPoints: number;
  armorClass: number;
  size: string;
  type: string;
  abilities: Record<string, { score: number }>;
  attack: { label: string; bonus: number; damage: string } | null;
  sourceBlob: string;
  path: string;
};
export const druidForms: Readonly<Record<string, Form>> = rawForms;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const id = z.string().min(1).max(128);
const neutral = (a: string | undefined) => !!a && ["ng", "ln", "n", "cn", "ne"].includes(a);
const sizeValues: Record<string, number> = {
  tiny: 2,
  small: 1,
  medium: 0,
  large: -1,
  huge: -2,
  gargantuan: -4,
  colossal: -8,
};
const milestones: Record<number, string[]> = {
  1: ["animal-companion", "nature-sense", "wild-empathy", "druidic"],
  2: ["woodland-stride"],
  3: ["trackless-step"],
  4: ["resist-natures-lure"],
  5: ["wild-shape"],
  9: ["venom-immunity"],
  13: ["thousand-faces"],
  15: ["timeless-body"],
};
const groups = [
  [
    "badger",
    "camel",
    "dire-rat",
    "dog",
    "dog-riding",
    "eagle",
    "hawk",
    "horse-light",
    "horse-heavy",
    "owl",
    "pony",
    "snake-small-viper",
    "snake-medium-viper",
    "wolf",
    "crocodile",
    "porpoise",
    "shark-medium",
    "squid",
  ],
  [
    "ape",
    "bear-black",
    "bison",
    "boar",
    "cheetah",
    "crocodile",
    "dire-badger",
    "dire-bat",
    "dire-weasel",
    "leopard",
    "lizard-monitor",
    "shark-large",
    "constrictor-snake",
    "snake-large-viper",
    "wolverine",
  ],
  [
    "bear-brown",
    "dire-wolverine",
    "crocodile-giant",
    "deinonychus",
    "dire-ape",
    "dire-boar",
    "dire-wolf",
    "elasmosaurus",
    "lion",
    "rhinoceros",
    "snake-huge-viper",
    "tiger",
  ],
  ["bear-polar", "dire-lion", "megaraptor", "shark-huge", "constrictor-snake-giant", "orca"],
  ["dire-bear", "elephant", "octopus-giant"],
  ["dire-shark", "dire-tiger", "squid-giant", "triceratops", "tyrannosaurus"],
];
const aquatic = new Set([
  "crocodile",
  "porpoise",
  "shark-medium",
  "squid",
  "shark-large",
  "elasmosaurus",
  "shark-huge",
  "orca",
  "octopus-giant",
  "dire-shark",
  "squid-giant",
]);
export function druidProfile(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  return {
    level,
    hitDie: 8,
    baseAttack: Math.floor((level * 3) / 4),
    fortitude: 2 + Math.floor(level / 2),
    reflex: Math.floor(level / 3),
    will: 2 + Math.floor(level / 2),
    shapeUses:
      level >= 18
        ? 6
        : level >= 14
          ? 5
          : level >= 10
            ? 4
            : level >= 7
              ? 3
              : level >= 6
                ? 2
                : level >= 5
                  ? 1
                  : 0,
    elementalUses: level >= 20 ? 3 : level >= 18 ? 2 : level >= 16 ? 1 : 0,
  };
}
export function verifiedDruid(s: Classic) {
  const b = s.details?.druid,
    rows = s.details?.advancement?.classLevels?.filter((c) => c.classId === "druid") ?? [];
  return b && rows.length === 1 && rows[0].level === b.level ? b : null;
}
export function druidMagicAllowed(s: Classic, descriptors: readonly string[], casting = false) {
  const b = verifiedDruid(s);
  if (!b) return !s.details?.druid;
  const a = s.details?.identity?.alignment;
  if (!neutral(a) || b.exDruid || b.prohibitedArmor || b.gameHour < b.blockedUntilHour)
    return false;
  if (
    casting &&
    b.shape &&
    !s.details?.feats?.some((f) => ["natural-spell", "srd35-feat-natural-spell"].includes(f.featId))
  )
    return false;
  return !descriptors.some(
    (d) =>
      (d === "good" && a === "ne") ||
      (d === "evil" && a === "ng") ||
      (d === "law" && a === "cn") ||
      (d === "chaos" && a === "ln"),
  );
}
export function druidSense(s: Classic, skill: string) {
  const b = verifiedDruid(s);
  return b &&
    !b.exDruid &&
    ["knowledge-nature", "survival"].includes(skill.replace(/^srd35-skill-/, ""))
    ? 2
    : 0;
}
export function druidCompanionProfile(level: number, formId: string, aquaticConfirmed: boolean) {
  const idx = groups.findIndex(
    (g, i) => g.includes(formId) && !(i === 0 && formId === "crocodile" && !aquaticConfirmed),
  );
  const f = druidForms[formId];
  if (
    idx < 0 ||
    !f ||
    level < 1 + idx * 3 ||
    (aquatic.has(formId) && !aquaticConfirmed && formId !== "crocodile")
  )
    return null;
  const effective = level - idx * 3,
    tier = Math.floor((effective - 1) / 3),
    bonusHd = tier * 2;
  const con = Math.floor((f.abilities.con.score - 10) / 2),
    str = f.abilities.str.score + tier,
    dex = f.abilities.dex.score + tier;
  const maximumHp = f.hitPoints + bonusHd * Math.max(1, 5 + con);
  const baseAttack = Math.floor(((f.hitDice + bonusHd) * 3) / 4);
  const attack = f.attack
    ? {
        ...f.attack,
        bonus:
          f.attack.bonus +
          baseAttack -
          Math.floor((f.hitDice * 3) / 4) +
          Math.floor((str - 10) / 2) -
          Math.floor((f.abilities.str.score - 10) / 2),
      }
    : null;
  return {
    effective,
    adjustment: idx * 3,
    bonusHd,
    naturalArmor: tier * 2,
    str,
    dex,
    bonusTricks: tier + 1,
    maximumHp,
    baseAttack,
    attack,
    features: [
      "link",
      "share-spells",
      ...(effective >= 3 ? ["evasion"] : []),
      ...(effective >= 6 ? ["devotion"] : []),
      ...(effective >= 9 ? ["multiattack"] : []),
      ...(effective >= 15 ? ["improved-evasion"] : []),
    ],
  };
}
export const druidCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum([
    "advance",
    "recover",
    "gear",
    "fall",
    "atone",
    "shape",
    "revert",
    "time",
    "companion",
    "release",
    "appearance",
    "companion-trick",
    "companion-care",
    "companion-damage",
    "companion-distance",
  ]),
  gameHour: z.number().int().nonnegative().optional(),
  gameDay: z.number().int().positive().optional(),
  prayerConfirmed: z.literal(true).optional(),
  metalArmor: z.boolean().optional(),
  metalShield: z.boolean().optional(),
  formId: id.optional(),
  familiarConfirmed: z.literal(true).optional(),
  aquaticConfirmed: z.boolean().default(false),
  ceremonyConfirmed: z.literal(true).optional(),
  appearance: z.string().trim().min(1).max(256).optional(),
  trick: id.optional(),
  amount: z.number().int().positive().optional(),
  careConfirmed: z.literal(true).optional(),
  distanceFeet: z.number().int().min(0).max(10000).optional(),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
});
type Clock = {
  status: string;
  encounterId: string;
  version: number;
  order: { characterId: string }[];
  turn: number;
};
export function updateDruid(raw: unknown, command: unknown, clock?: Clock) {
  const a = characterSheetSchema.safeParse(raw),
    q = druidCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const s = a.data,
    d = s.details,
    b = verifiedDruid(s),
    cmd = q.data;
  if (!d || !d.identity?.alignment || (d.druid && !b)) return null;
  const active = clock?.status === "active";
  const turnAction =
    cmd.action === "shape" || cmd.action === "revert" || cmd.action === "companion-distance";
  if (
    active
      ? !turnAction ||
        clock.encounterId !== cmd.encounterId ||
        clock.version !== cmd.encounterVersion ||
        clock.order[clock.turn]?.characterId !== cmd.characterId
      : !!cmd.encounterId || !!cmd.encounterVersion
  )
    return null;
  if (cmd.action === "advance") {
    if (
      !neutral(d.identity.alignment) ||
      b?.exDruid ||
      b?.shape ||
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
      p = druidProfile(level),
      old = b ? druidProfile(b.level) : null,
      xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0)),
      cast = classicCastingProfile("druid", level, s.abilityScores.wis);
    if (!p || !cast || xp === null || s.experience < xp) return null;
    const source = d.spellcasting?.find((x) => x.sourceId === "druid"),
      hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 8 : 5) + Math.floor((s.abilityScores.con - 10) / 2));
    const cp = b?.companion,
      profile = cp ? druidCompanionProfile(level, cp.creatureId, true) : null;
    const companion =
      cp && profile
        ? {
            ...cp,
            maximumHp: profile.maximumHp,
            currentHp:
              cp.currentHp === 0
                ? 0
                : Math.min(profile.maximumHp, cp.currentHp + profile.maximumHp - cp.maximumHp),
          }
        : cp;
    const result = characterSheetSchema.safeParse({
      ...s,
      details: {
        ...d,
        druid: {
          ...b,
          level,
          shapeUsed: b?.shapeUsed ?? 0,
          elementalUsed: b?.elementalUsed ?? 0,
          companion,
        },
        identity: {
          ...d.identity,
          languages: [...new Set([...(d.identity.languages ?? []), "druidic"])],
        },
        skillRulesMode: "core-class",
        spellRulesMode: "core-class",
        advancement: {
          ...d.advancement,
          classLevels: [{ classId: "druid", level, hitDie: 8 }],
          skillAllocationLevel: level,
          skillAllocationClassId: "druid",
          unspentSkillPoints:
            (d.advancement?.unspentSkillPoints ?? 0) +
            Math.max(1, 4 + Math.floor((s.abilityScores.int - 10) / 2)) * (level === 1 ? 4 : 1),
        },
        combat: {
          ...d.combat,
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
            "dagger",
            "dart",
            "quarterstaff",
            "scimitar",
            "sickle",
            "shortspear",
            "sling",
            "spear",
          ],
          armorIds: ["padded", "leather", "hide", "ironwood"],
          shieldIds: ["wooden-light-shield", "wooden-heavy-shield"],
        },
        features: [
          ...(d.features ?? []),
          ...(milestones[level] ?? []).map((f) => ({
            featureId: "srd35-druid-" + f,
            sourceId: "druid",
            category: "class",
          })),
        ],
        spellcasting: [
          {
            ...source,
            sourceId: "druid",
            tradition: "divine",
            castingMode: "prepared",
            casterLevel: level,
            ability: "wis",
            conversion: "summon-nature-ally",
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
  const hour = cmd.gameHour ?? b.gameHour;
  if (hour < b.gameHour || (active && hour !== b.gameHour)) return null;
  if (
    b.shape &&
    hour >= b.shape.expiresHour &&
    cmd.action !== "time" &&
    cmd.action !== "revert" &&
    cmd.action !== "fall"
  )
    return null;
  let next = { ...b, gameHour: hour };
  let sheet: Classic = s;
  const revert = () => {
    const shape = b.shape;
    if (!shape) return false;
    sheet = {
      ...s,
      abilityScores: { ...s.abilityScores, ...shape.originalPhysical },
      details: {
        ...d,
        identity: { ...d.identity, size: shape.originalSize },
        combat: {
          ...d.combat,
          armorClass: shape.originalArmor ? JSON.parse(shape.originalArmor) : undefined,
          attacks: shape.originalAttacks ? JSON.parse(shape.originalAttacks) : undefined,
          speed: shape.originalSpeed ? JSON.parse(shape.originalSpeed) : undefined,
        },
      },
    };
    next = { ...next, shape: undefined };
    return true;
  };
  if (cmd.action === "time") {
    if (b.shape && hour >= b.shape.expiresHour) revert();
  } else if (cmd.action === "gear") {
    if (cmd.metalArmor === undefined || cmd.metalShield === undefined || b.shape) return null;
    const prohibited = cmd.metalArmor || cmd.metalShield;
    next = {
      ...next,
      prohibitedArmor: prohibited,
      blockedUntilHour: prohibited ? hour + 24 : b.prohibitedArmor ? hour + 24 : b.blockedUntilHour,
    };
  } else if (cmd.action === "fall") {
    if (b.exDruid) return null;
    if (b.shape) revert();
    next = { ...next, exDruid: true, companion: undefined };
  } else if (cmd.action === "atone") {
    if (!b.exDruid || !neutral(d.identity.alignment)) return null;
    next = { ...next, exDruid: false };
  } else if (cmd.action === "recover") {
    if (
      !druidMagicAllowed(s, []) ||
      !cmd.prayerConfirmed ||
      !cmd.gameDay ||
      cmd.gameDay <= (b.lastRecoveryDay ?? 0) ||
      b.shape
    )
      return null;
    next = { ...next, shapeUsed: 0, elementalUsed: 0, lastRecoveryDay: cmd.gameDay };
  } else if (cmd.action === "release") {
    if (!b.companion) return null;
    next = { ...next, companion: undefined };
  } else if (cmd.action === "companion") {
    if (
      b.exDruid ||
      b.shape ||
      !cmd.formId ||
      !cmd.ceremonyConfirmed ||
      (b.companion && b.companion.currentHp > 0)
    )
      return null;
    const p = druidCompanionProfile(b.level, cmd.formId, cmd.aquaticConfirmed);
    if (!p) return null;
    next = {
      ...next,
      companion: {
        id: cmd.operationId,
        creatureId: cmd.formId,
        adjustment: p.adjustment,
        currentHp: p.maximumHp,
        maximumHp: p.maximumHp,
        tricks: [],
        temporaryHp: 0,
        sharedEffects: [],
      },
    };
  } else if (cmd.action === "companion-trick") {
    const c = b.companion,
      p = c ? druidCompanionProfile(b.level, c.creatureId, true) : null;
    if (
      !c ||
      !p ||
      !cmd.trick ||
      ![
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
      ].includes(cmd.trick) ||
      c.tricks.includes(cmd.trick) ||
      c.tricks.length >= p.bonusTricks ||
      b.exDruid
    )
      return null;
    next = { ...next, companion: { ...c, tricks: [...c.tricks, cmd.trick] } };
  } else if (cmd.action === "companion-care") {
    const c = b.companion;
    if (
      !c ||
      !c.currentHp ||
      !cmd.careConfirmed ||
      !cmd.gameDay ||
      cmd.gameDay <= (c.lastCareDay ?? 0) ||
      cmd.amount === undefined ||
      cmd.amount > c.maximumHp - c.currentHp
    )
      return null;
    next = {
      ...next,
      companion: { ...c, currentHp: c.currentHp + cmd.amount, lastCareDay: cmd.gameDay },
    };
  } else if (cmd.action === "companion-distance") {
    const c = b.companion;
    if (!c || cmd.distanceFeet === undefined) return null;
    next = {
      ...next,
      companion: {
        ...c,
        distanceFeet: cmd.distanceFeet,
        ...(cmd.distanceFeet > 5 ? { sharedEffects: [], temporaryHp: 0 } : {}),
      },
    };
  } else if (cmd.action === "companion-damage") {
    const c = b.companion;
    if (!c || !cmd.amount || !c.currentHp) return null;
    next = {
      ...next,
      companion: {
        ...c,
        currentHp: Math.max(0, c.currentHp - Math.max(0, cmd.amount - c.temporaryHp)),
        temporaryHp: Math.max(0, c.temporaryHp - cmd.amount),
      },
    };
  } else if (cmd.action === "appearance") {
    if (b.shape || b.level < 13 || !cmd.appearance || !druidMagicAllowed(s, [])) return null;
    next = { ...next, appearance: cmd.appearance };
  } else if (cmd.action === "revert") {
    if (!classicConditionState(s).canAttack || !revert()) return null;
  } else if (cmd.action === "shape") {
    if (
      b.shape ||
      !cmd.formId ||
      !cmd.familiarConfirmed ||
      !druidMagicAllowed(s, []) ||
      !classicConditionState(s).canAttack ||
      d.combat?.concentration
    )
      return null;
    const f = druidForms[cmd.formId],
      p = druidProfile(b.level);
    if (!f || !p || f.level > b.level) return null;
    const elemental = f.type === "elemental",
      allowed = elemental
        ? b.level >= 16 &&
          ["small", "medium", "large", ...(b.level >= 20 ? ["huge"] : [])].includes(f.size) &&
          /^(air|earth|fire|water)-elemental-/.test(cmd.formId)
        : b.level >= 5 &&
          (f.type === "animal" || (f.type === "plant" && b.level >= 12)) &&
          [
            "small",
            "medium",
            ...(b.level >= 8 ? ["large"] : []),
            ...(b.level >= 11 ? ["tiny"] : []),
            ...(f.type === "animal" && activeSeventhEighth(s, "diminutive-wild-shape")
              ? ["diminutive"]
              : []),
            ...(b.level >= 15 ? ["huge"] : []),
            ...(f.type === "animal" && gargantuanWildShape(s) ? ["gargantuan"] : []),
            ...(f.type === "animal" && colossalWildShape(s) && gargantuanWildShape(s)
              ? ["colossal"]
              : []),
          ].includes(f.size);
    if (!allowed || (elemental ? b.elementalUsed >= p.elementalUses : b.shapeUsed >= p.shapeUses))
      return null;
    const { str, dex, con } = s.abilityScores,
      originalSize = d.identity.size,
      physical = {
        str: f.abilities.str.score,
        dex: f.abilities.dex.score,
        con: f.abilities.con.score,
      };
    const dexMod = Math.floor((physical.dex - 10) / 2),
      size = sizeValues[f.size] ?? 0,
      natural = Math.max(0, f.armorClass - 10 - dexMod - size);
    const originalArmor = d.combat?.armorClass ? JSON.stringify(d.combat.armorClass) : undefined,
      originalAttacks = d.combat?.attacks ? JSON.stringify(d.combat.attacks) : undefined,
      originalSpeed = d.combat?.speed ? JSON.stringify(d.combat.speed) : undefined;
    const attack = f.attack,
      damageType =
        attack && /bite|claw|talon|gore/i.test(attack.label)
          ? /bite|gore/i.test(attack.label)
            ? "piercing"
            : "slashing"
          : "bludgeoning";
    // Use source primary attack damage, adjust its attack bonus to retained class BAB.
    const attackProfile = attack
      ? [
          {
            id: "wild-natural",
            label: attack.label,
            mode: "natural",
            attackBonuses: [
              attack.bonus + Math.floor((b.level * 3) / 4) - Math.floor((f.hitDice * 3) / 4),
            ],
            damage: attack.damage,
            damageType: [damageType],
          },
        ]
      : [];
    const hp = d.combat?.hitPoints,
      restored =
        hp?.current !== undefined && hp.maximum !== undefined
          ? { ...hp, current: Math.min(hp.maximum, hp.current + b.level) }
          : hp;
    const result = characterSheetSchema.safeParse({
      ...s,
      abilityScores: { ...s.abilityScores, ...physical },
      details: {
        ...d,
        identity: { ...d.identity, size: f.size },
        combat: {
          ...d.combat,
          hitPoints: restored,
          armorClass: { natural, size },
          attacks: attackProfile,
          speed: /whale/.test(cmd.formId) ? { swim: 40, land: 0 } : undefined,
        },
      },
    });
    if (!result.success || result.data.system !== CampaignSystem.Dnd35) return null;
    sheet = result.data;
    next = {
      ...next,
      shapeUsed: b.shapeUsed + (elemental ? 0 : 1),
      elementalUsed: b.elementalUsed + (elemental ? 1 : 0),
      shape: {
        formId: cmd.formId,
        expiresHour: hour + b.level,
        originalPhysical: { str, dex, con },
        originalSize,
        originalArmor,
        originalAttacks,
        originalSpeed,
      },
    };
  } else return null;
  const result = characterSheetSchema.safeParse({
    ...sheet,
    details: { ...sheet.details, druid: next },
  });
  return result.success ? result.data : null;
}
const source = {
  key: "revised-srd-35-core-classes",
  locator: "Classes I: Druid",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
export const druidCatalog = [
  ...Object.values(milestones)
    .flat()
    .map((id) =>
      d20EntitySchema.parse({
        schemaVersion: 1,
        kind: "feature",
        id: "srd35-druid-" + id,
        revision: 1,
        ruleset: pin,
        name: id.replace(/-/g, " "),
        metadata: { visibility: "catalog", tags: ["druid", id, "srd35"], source },
        data: {},
      }),
    ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "druid",
    revision: 1,
    ruleset: pin,
    name: "Druid",
    summary: "Neutral divine nature caster with animal companion, wild shape and nature abilities.",
    metadata: {
      visibility: "catalog",
      tags: ["druid", "nature", "wild-shape", "animal-companion", "srd35"],
      source,
    },
    data: {
      category: "base",
      adjudication: "reference",
      maximumClassLevel: 20,
      hitDie: 8,
      keyAbilities: ["wis", "cha"],
      skillPoints: { perLevel: 4, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      casting: [
        {
          tradition: "divine",
          ability: "wis",
          mode: "prepared",
          maximumRank: 9,
          progressionKey: "druid-spells",
        },
      ],
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = druidProfile(i + 1)!;
        return {
          level: p.level,
          grants: (milestones[p.level] ?? []).map((id) => ({
            kind: "feature",
            id: "srd35-druid-" + id,
            revision: 1,
            ruleset: pin,
          })),
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
          },
          resources: [
            { id: "wild-shape", maximum: p.shapeUses, reset: "day" },
            { id: "elemental-shape", maximum: p.elementalUses, reset: "day" },
          ],
        };
      }),
    },
  }),
];
export const druidCreatureCatalog = Object.entries(druidForms).map(([key, f]) =>
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "creature",
    id: "srd35-druid-form-" + key,
    revision: 1,
    ruleset: pin,
    name: f.name,
    summary: key.endsWith("-colossal")
      ? "Advanced animal form derived from the licensed monster advancement and size rules; special abilities separately adjudicated."
      : "Licensed core creature statistics for reviewed Druid forms; special abilities remain separately adjudicated.",
    metadata: {
      visibility: "catalog",
      tags: [
        "druid",
        "wild-shape",
        f.type,
        f.size,
        ...(groups.some((g) => g.includes(key)) ? ["animal-companion"] : []),
      ],
      source: {
        key: "revised-srd-35-creatures",
        locator: f.path,
        license: "ogl-1.0a",
        attributionKey: "revised-srd-35-core",
      },
    },
    data: {
      level: f.level,
      size: f.size,
      type: f.type,
      abilities: f.abilities,
      hitPoints: f.hitPoints,
      armorClass: f.armorClass,
    },
    extension: {
      srd35Source: {
        sourceBlob: f.sourceBlob,
        hitDice: f.hitDice,
        mechanicsStatus: "druid-core-stats",
        ...(f.attack ? { attack: f.attack } : {}),
      },
    },
  }),
);

export function druidFeySave(s: Classic, feySpellLike: boolean) {
  const b = verifiedDruid(s);
  return b && !b.exDruid && b.level >= 4 && feySpellLike ? 4 : 0;
}
export function druidWoodlandStride(s: Classic, magicalTerrain: boolean) {
  const b = verifiedDruid(s);
  return !!b && !b.exDruid && b.level >= 2 && !magicalTerrain;
}
export function druidTrackless(s: Classic, naturalTerrain: boolean, leaveTrail: boolean) {
  const b = verifiedDruid(s);
  return !!b && !b.exDruid && b.level >= 3 && naturalTerrain && !leaveTrail;
}
export function druidCompanionSave(
  level: number,
  formId: string,
  kind: string,
  passed: boolean,
  half: boolean,
  enchantment: boolean,
) {
  const p = druidCompanionProfile(level, formId, true);
  if (!p) return null;
  return {
    factor:
      kind === "reflex" && half && p.effective >= 3
        ? passed
          ? 0
          : p.effective >= 15
            ? 0.5
            : 1
        : passed
          ? half
            ? 0.5
            : 0
          : 1,
    bonus: kind === "will" && enchantment && p.effective >= 6 ? 4 : 0,
  };
}

export function expireDruidSharedEffects(
  raw: unknown,
  encounterId: string | null,
  round: number,
  ended: boolean,
) {
  const a = characterSheetSchema.safeParse(raw);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35) return null;
  const b = verifiedDruid(a.data),
    r = a.data.details?.ranger,
    c = b?.companion ?? r?.companion;
  if ((!b && !r) || !c)
    return (
      expirePaladinSharedEffects(raw, encounterId, round, ended) ??
      expireFamiliarEffects(raw, encounterId, round, ended)
    );
  const keep = c.sharedEffects.filter(
    (e) =>
      !(encounterId === null || e.encounterId === encounterId) ||
      (!ended && e.expiresRound > round),
  );
  if (keep.length === c.sharedEffects.length)
    return (
      expirePaladinSharedEffects(raw, encounterId, round, ended) ??
      expireFamiliarEffects(raw, encounterId, round, ended)
    );
  const removed = c.sharedEffects
    .filter((e) => !keep.includes(e))
    .reduce((n, e) => n + (e.temporaryHp ?? 0), 0);
  const next = characterSheetSchema.parse({
    ...a.data,
    details: {
      ...a.data.details,
      [b ? "druid" : "ranger"]: {
        ...(b ?? r),
        companion: { ...c, sharedEffects: keep, temporaryHp: Math.max(0, c.temporaryHp - removed) },
      },
    },
  });
  const result = expirePaladinSharedEffects(next, encounterId, round, ended) ?? next;
  return expireFamiliarEffects(result, encounterId, round, ended) ?? result;
}
