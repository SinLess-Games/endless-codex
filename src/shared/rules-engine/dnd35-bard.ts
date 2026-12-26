import { activeSeventhEighth } from "./dnd35-feat-seventh-eighth";
import { abilityFocusBonus } from "./dnd35-feat-first-ten";
import { wilderEuphoria } from "./dnd35-wilder";
import { paladinCourageBonus } from "./dnd35-paladin";
import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { bardSongIds } from "@/shared/schemas/dnd35-bard";
import { classicMinimumExperience } from "./dnd35-progression";
import { classicCastingProfile } from "./dnd35-casting";
import { classicConditionState } from "./dnd35-conditions";
import { d20EntitySchema } from "@/shared/d20/entities";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const knownRows = [
  "4",
  "52",
  "63",
  "632",
  "643",
  "643",
  "6442",
  "6443",
  "6443",
  "64442",
  "64443",
  "64443",
  "644442",
  "644443",
  "644443",
  "6544442",
  "6554443",
  "6555443",
  "6555544",
  "6555554",
];
export const bardSongs: Record<
  (typeof bardSongIds)[number],
  { level: number; ranks: number; rounds: number; concentration: boolean }
> = {
  countersong: { level: 1, ranks: 3, rounds: 10, concentration: true },
  "deafening-song": { level: 1, ranks: 24, rounds: 10, concentration: false },
  fascinate: { level: 1, ranks: 3, rounds: 20, concentration: true },
  "inspire-courage": { level: 1, ranks: 3, rounds: 1000, concentration: false },
  "inspire-competence": { level: 3, ranks: 6, rounds: 20, concentration: true },
  suggestion: { level: 6, ranks: 9, rounds: 1, concentration: false },
  "inspire-greatness": { level: 9, ranks: 12, rounds: 1000, concentration: false },
  "song-of-freedom": { level: 12, ranks: 15, rounds: 10, concentration: true },
  "inspire-heroics": { level: 15, ranks: 18, rounds: 1000, concentration: false },
  "mass-suggestion": { level: 18, ranks: 21, rounds: 1, concentration: false },
};
export function bardProfile(level: number) {
  if (!Number.isInteger(level) || level < 1 || level > 20) return null;
  return {
    level,
    hitDie: 6,
    baseAttack: Math.floor((level * 3) / 4),
    fortitude: Math.floor(level / 3),
    reflex: 2 + Math.floor(level / 2),
    will: 2 + Math.floor(level / 2),
    musicUses: level,
    known: [...knownRows[level - 1]].map(Number),
    inspireCourage: level >= 20 ? 4 : level >= 14 ? 3 : level >= 8 ? 2 : 1,
  };
}
export function verifiedBard(s: Classic) {
  const b = s.details?.bard,
    rows = s.details?.advancement?.classLevels?.filter((x) => x.classId === "bard") ?? [];
  return b && rows.length === 1 && rows[0].level === b.level ? b : null;
}
export function bardMusicActive(s: Classic) {
  return verifiedBard(s)?.active;
}
export function bardKnowledgeBonus(s: Classic) {
  const b = verifiedBard(s);
  if (!b) return null;
  return (
    b.level +
    Math.floor(
      (s.abilityScores.int +
        (s.details?.abilities?.inherent?.int ?? 0) -
        (s.details?.abilities?.drain?.int ?? 0) -
        10) /
        2,
    ) +
    (s.skillRankHalves.some(
      (x) => x.skillId.replace(/^srd35-skill-/, "") === "knowledge-history" && x.halves >= 10,
    )
      ? 2
      : 0)
  );
}
export function bardEffectModifiers(sheet: Classic, statistic: string) {
  const bonus = wilderEuphoria(sheet);
  const effects = (sheet.details?.bardEffects ?? []).flatMap((e, index, all) => {
    if (e.song === "inspire-courage" && ["attack.melee", "attack.ranged"].includes(statistic))
      return [{ type: "morale", amount: e.amount, sourceId: e.id }];
    if (e.song === "inspire-competence" && statistic === "skill." + e.skillId)
      return [{ type: "competence", amount: 2, sourceId: e.id }];
    if (
      e.song === "inspire-greatness" &&
      ["attack.melee", "attack.ranged", "save.fortitude"].includes(statistic)
    )
      return [
        { type: "competence", amount: statistic === "save.fortitude" ? 1 : 2, sourceId: e.id },
      ];
    if (
      e.song === "inspire-heroics" &&
      all.findIndex((other) => other.song === "inspire-heroics") === index &&
      (statistic.startsWith("save.") || statistic.startsWith("armorClass."))
    )
      return [
        {
          type: statistic.startsWith("armorClass.") ? "dodge" : "morale",
          amount: 4,
          sourceId: e.id,
        },
      ];
    return [];
  });
  return bonus && (statistic.startsWith("attack.") || statistic.startsWith("save."))
    ? [...effects, { type: "morale", amount: bonus, sourceId: "wilder-euphoria" }]
    : effects;
}
export function bardCourageDamage(sheet: Classic) {
  return Math.max(
    wilderEuphoria(sheet),
    ...(sheet.details?.bardEffects ?? [])
      .filter((e) => e.song === "inspire-courage")
      .map((e) => e.amount),
  );
}
export function bardSituationalSave(
  sheet: Classic,
  traits: readonly string[],
  base: number,
  die: number,
) {
  const effects = sheet.details?.bardEffects ?? [];
  const morale = traits.some((x) => ["fear", "charm"].includes(x))
    ? Math.max(0, ...effects.filter((x) => x.song === "inspire-courage").map((x) => x.amount))
    : 0;
  const alreadyMorale = Math.max(
    0,
    ...effects.filter((x) => x.song === "inspire-heroics").map(() => 4),
  );
  const adjust = Math.max(0, Math.max(morale, paladinCourageBonus(sheet, traits)) - alreadyMorale);
  const countersong = traits.some((x) => ["sonic", "language-dependent"].includes(x))
    ? Math.max(0, ...effects.filter((x) => x.song === "countersong").map((x) => x.check ?? 0))
    : 0;
  return countersong > 0 ? Math.max(base + adjust, countersong - die) : base + adjust;
}
const id = z.string().min(1).max(128);
export const bardCommandSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum(["advance", "recover", "gear", "alignment"]),
  gameDay: z.number().int().positive().optional(),
  restConfirmed: z.literal(true).optional(),
  armor: z.enum(["none", "light", "medium", "heavy"]).optional(),
  armorFailure: z.number().int().min(0).max(100).optional(),
  shieldFailure: z.number().int().min(0).max(100).optional(),
  alignment: z.enum(["lg", "ng", "cg", "ln", "n", "cn", "le", "ne", "ce"]).optional(),
});
const lawful = (s: Classic) => ["lg", "ln", "le"].includes(s.details?.identity?.alignment ?? "");
const milestones: Record<number, string[]> = {
  1: ["bardic-knowledge", "bardic-music", "countersong", "fascinate", "inspire-courage"],
  3: ["inspire-competence"],
  6: ["suggestion"],
  9: ["inspire-greatness"],
  12: ["song-of-freedom"],
  15: ["inspire-heroics"],
  18: ["mass-suggestion"],
};
export function updateBard(raw: unknown, command: unknown, activeEncounter = false) {
  const a = characterSheetSchema.safeParse(raw),
    q = bardCommandSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success || activeEncounter)
    return null;
  const sheet = a.data,
    d = sheet.details,
    b = verifiedBard(sheet),
    cmd = q.data;
  if (d?.bard && !b) return null;
  if (cmd.action === "advance") {
    if (
      lawful(sheet) ||
      !d?.identity?.alignment ||
      d.conditions?.length ||
      d.combat?.concentration ||
      b?.active
    )
      return null;
    const cls = d.advancement?.classLevels ?? [];
    if (
      !b &&
      (cls.length ||
        d.advancement?.racialHitDice ||
        sheet.experience !== 0 ||
        d.spellcasting?.length)
    )
      return null;
    const level = (b?.level ?? 0) + 1,
      p = bardProfile(level),
      old = b ? bardProfile(b.level) : null,
      cast = classicCastingProfile("bard", level, sheet.abilityScores.cha);
    const xp = classicMinimumExperience(level + (d.advancement?.levelAdjustment ?? 0));
    if (!p || !cast || xp === null || sheet.experience < xp) return null;
    const source = d.spellcasting?.find((s) => s.sourceId === "bard");
    const hp = d.combat?.hitPoints,
      gain = Math.max(1, (level === 1 ? 6 : 4) + Math.floor((sheet.abilityScores.con - 10) / 2));
    const result = characterSheetSchema.safeParse({
      ...sheet,
      details: {
        ...d,
        bard: {
          ...b,
          level,
          musicUsed: b?.musicUsed ?? 0,
          armor: b?.armor ?? "none",
          armorFailure: b?.armorFailure ?? 0,
          shieldFailure: b?.shieldFailure ?? 0,
        },
        skillRulesMode: "core-class",
        spellRulesMode: "core-class",
        advancement: {
          ...d.advancement,
          classLevels: [{ classId: "bard", level, hitDie: 6 }],
          skillAllocationLevel: level,
          skillAllocationClassId: "bard",
          unspentSkillPoints:
            (d.advancement?.unspentSkillPoints ?? 0) +
            Math.max(1, 6 + Math.floor((sheet.abilityScores.int - 10) / 2)) * (level === 1 ? 4 : 1),
        },
        combat: {
          ...d.combat,
          hitPoints: {
            ...hp,
            maximum: (hp?.maximum ?? 0) + gain,
            current: (hp?.current ?? 0) + gain,
          },
          baseAttackBonus: (d.combat?.baseAttackBonus ?? 0) + p.baseAttack - (old?.baseAttack ?? 0),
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
          weaponIds: ["simple", "longsword", "rapier", "sap", "short-sword", "shortbow", "whip"],
          armorIds: ["light"],
          shieldIds: ["buckler", "light-shield", "heavy-shield"],
        },
        features: [
          ...(d.features ?? []),
          ...(milestones[level] ?? []).map((f) => ({
            featureId: "srd35-bard-" + f,
            sourceId: "bard",
            category: "class",
          })),
        ],
        spellcasting: [
          {
            ...source,
            sourceId: "bard",
            tradition: "arcane",
            castingMode: "spontaneous",
            casterLevel: level,
            ability: "cha",
            slots: cast.slots.map((x) => ({
              ...x,
              used: source?.slots?.find((s) => s.level === x.level)?.used ?? 0,
            })),
            spells: source?.spells ?? [],
          },
        ],
      },
    });
    return result.success ? result.data : null;
  }
  if (!b || !d || b.active) return null;
  let next = { ...b },
    details = d;
  if (cmd.action === "recover") {
    if (!cmd.restConfirmed || !cmd.gameDay || cmd.gameDay <= (b.lastRecoveryDay ?? 0)) return null;
    next = { ...b, musicUsed: 0, lastRecoveryDay: cmd.gameDay };
  } else if (cmd.action === "alignment") {
    if (!cmd.alignment) return null;
    details = { ...d, identity: { ...d.identity, alignment: cmd.alignment } };
  } else if (cmd.action === "gear") {
    if (!cmd.armor || cmd.armorFailure === undefined || cmd.shieldFailure === undefined)
      return null;
    next = {
      ...b,
      armor: cmd.armor,
      armorFailure: cmd.armorFailure,
      shieldFailure: cmd.shieldFailure,
    };
    details = {
      ...d,
      spellcasting: d.spellcasting?.map((s) =>
        s.sourceId === "bard"
          ? {
              ...s,
              arcaneSpellFailurePercent: Math.min(
                100,
                cmd.shieldFailure! +
                  (["none", "light"].includes(cmd.armor!) ? 0 : cmd.armorFailure!),
              ),
            }
          : s,
      ),
    };
  } else return null;
  const result = characterSheetSchema.safeParse({ ...sheet, details: { ...details, bard: next } });
  return result.success ? result.data : null;
}
export function learnBardSpells(
  raw: unknown,
  request: {
    sourceId: string;
    preparations: {
      spellId: string;
      level: number;
      slotLevel: number;
      count: number;
      metamagicFeatIds?: string[];
      domainId?: string;
      specialistSlot?: boolean;
    }[];
    replaceSpellId?: string;
  },
  definitions: readonly unknown[],
) {
  const a = characterSheetSchema.safeParse(raw);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35) return null;
  const sheet = a.data,
    d = sheet.details,
    b = verifiedBard(sheet),
    source = d?.spellcasting?.find((s) => s.sourceId === "bard"),
    p = b && bardProfile(b.level);
  if (!b || !d || !source || !p || request.sourceId !== "bard" || !request.preparations.length)
    return null;
  const old = (source.spells ?? []).filter((s) => s.known),
    spells = [...old];
  let swapped = false;
  if (request.replaceSpellId) {
    const prior = spells.find((s) => s.spellId === request.replaceSpellId),
      highest = Math.max(
        ...(source.slots ?? [])
          .filter((s) => (s.base ?? 0) + (s.bonus ?? 0) > 0)
          .map((s) => s.level),
      );
    if (
      !prior ||
      b.level < 5 ||
      (b.level - 5) % 3 !== 0 ||
      b.lastSwapLevel === b.level ||
      prior.level > highest - 2 ||
      !request.preparations.some((x) => x.level === prior.level)
    )
      return null;
    spells.splice(spells.indexOf(prior), 1);
    swapped = true;
  }
  for (const e of request.preparations) {
    const def = definitions
      .map((x) => d20EntitySchema.safeParse(x))
      .find((x) => x.success && x.data.id === e.spellId);
    if (
      !def?.success ||
      def.data.kind !== "spell" ||
      def.data.metadata.visibility !== "catalog" ||
      def.data.ruleset.system !== sheet.system ||
      def.data.ruleset.rulesetVersion !== 1 ||
      def.data.ruleset.sheetVersion !== 1 ||
      e.count !== 1 ||
      e.slotLevel !== e.level ||
      e.metamagicFeatIds?.length ||
      e.domainId ||
      e.specialistSlot
    )
      return null;
    if (
      !def.data.data.spellLists?.some(
        (x) => x.source.kind === "class" && x.source.id === "bard" && x.level === e.level,
      ) ||
      sheet.abilityScores.cha < 10 + e.level ||
      !(source.slots ?? []).some(
        (s) => s.level === e.level && (s.base ?? 0) + (s.bonus ?? 0) > 0,
      ) ||
      spells.some((s) => s.spellId === e.spellId) ||
      spells.filter((s) => s.level === e.level).length >= (p.known[e.level] ?? 0)
    )
      return null;
    spells.push({ spellId: e.spellId, level: e.level, known: true });
  }
  const result = characterSheetSchema.safeParse({
    ...sheet,
    details: {
      ...d,
      bard: { ...b, ...(swapped ? { lastSwapLevel: b.level } : {}) },
      spellcasting: d.spellcasting?.map((s) => (s === source ? { ...s, spells } : s)),
    },
  });
  return result.success ? result.data : null;
}
const source = {
  key: "revised-srd-35-core-classes",
  locator: "Classes I: Bard",
  license: "ogl-1.0a",
  attributionKey: "revised-srd-35-core",
};
export const bardCatalog = [
  ...Object.values(milestones)
    .flat()
    .map((id) =>
      d20EntitySchema.parse({
        schemaVersion: 1,
        kind: "feature",
        id: "srd35-bard-" + id,
        revision: 1,
        ruleset: pin,
        name: id.replace(/-/g, " "),
        metadata: { visibility: "catalog", tags: ["bard", id, "srd35"], source },
        data: {},
      }),
    ),
  d20EntitySchema.parse({
    schemaVersion: 1,
    kind: "class",
    id: "bard",
    revision: 1,
    ruleset: pin,
    name: "Bard",
    summary: "Nonlawful Charisma-based spontaneous arcane performer and lorekeeper.",
    metadata: { visibility: "catalog", tags: ["bard", "arcane", "music", "srd35"], source },
    data: {
      category: "base",
      adjudication: "reference",
      maximumClassLevel: 20,
      hitDie: 6,
      keyAbilities: ["cha", "int"],
      skillPoints: { perLevel: 6, ability: "int", firstLevelMultiplier: 4, minimum: 1 },
      casting: [
        {
          tradition: "arcane",
          ability: "cha",
          mode: "spontaneous",
          maximumRank: 6,
          progressionKey: "bard-spells",
        },
      ],
      progression: Array.from({ length: 20 }, (_, i) => {
        const p = bardProfile(i + 1)!;
        return {
          level: p.level,
          grants: (milestones[p.level] ?? []).map((id) => ({
            kind: "feature",
            id: "srd35-bard-" + id,
            revision: 1,
            ruleset: pin,
          })),
          statistics: {
            "base-attack": p.baseAttack,
            fortitude: p.fortitude,
            reflex: p.reflex,
            will: p.will,
            "inspire-courage": p.inspireCourage,
          },
          resources: [{ id: "bardic-music", maximum: p.musicUses, reset: "day" }],
        };
      }),
    },
  }),
];

export const bardPerformanceSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  action: z.enum(["start", "maintain", "stop", "suggest", "interrupt"]),
  song: z.enum(bardSongIds).optional(),
  performSkill: id,
  targets: z
    .array(
      z.strictObject({
        characterId: id,
        revision: z.number().int().positive(),
        distanceFeet: z.number().int().min(0).max(1000),
        canHear: z.boolean(),
        canSee: z.boolean(),
        willing: z.boolean(),
        languageUnderstood: z.boolean().optional(),
      }),
    )
    .max(20),
  encounterId: z.uuid().optional(),
  encounterVersion: z.number().int().positive().optional(),
  gameDay: z.number().int().positive(),
  round: z.number().int().nonnegative(),
  safeConfirmed: z.boolean().default(false),
  skillId: id.optional(),
  suggestion: z.string().trim().min(1).max(500).optional(),
  freedomConditionId: id.optional(),
});
type Member = { characterId: string; sheet: unknown };
type Clock = {
  encounterId: string;
  version: number;
  round: number;
  status: string;
  order: { characterId: string }[];
  turn: number;
};
const lingering = (song: string) =>
  ["inspire-courage", "inspire-greatness", "inspire-heroics"].includes(song);
const checkDie = (roll: (sides: number) => number, sides: number) => {
  const n = roll(sides);
  if (!Number.isInteger(n) || n < 1 || n > sides) throw Error("Invalid game die");
  return n;
};
export function performBard(
  raw: unknown,
  command: unknown,
  members: readonly Member[],
  clock: Clock | undefined,
  roll: (sides: number) => number,
  statistic: (s: Classic, key: string) => number | undefined,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = bardPerformanceSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const sheet = a.data,
    d = sheet.details,
    b = verifiedBard(sheet),
    cmd = q.data;
  if (!d || !b) return null;
  const inCombat = clock?.status === "active";
  if (
    inCombat &&
    (clock.encounterId !== cmd.encounterId ||
      clock.version !== cmd.encounterVersion ||
      clock.round !== cmd.round ||
      clock.order[clock.turn]?.characterId !== cmd.characterId)
  )
    return null;
  if (!inCombat && (cmd.encounterId || cmd.encounterVersion || !cmd.safeConfirmed)) return null;
  if (
    new Set(cmd.targets.map((t) => t.characterId)).size !== cmd.targets.length ||
    members.length !== cmd.targets.length
  )
    return null;
  const targetSheets = new Map<string, Classic>();
  for (const entry of members) {
    const s = characterSheetSchema.safeParse(entry.sheet);
    if (
      !s.success ||
      s.data.system !== CampaignSystem.Dnd35 ||
      !cmd.targets.some((t) => t.characterId === entry.characterId)
    )
      return null;
    targetSheets.set(entry.characterId, s.data);
  }
  const old = b.active,
    song = cmd.song ?? old?.song;
  if (!song) return null;
  if (song === "deafening-song" && (!activeSeventhEighth(sheet, "deafening-song") || !inCombat))
    return null;
  const spec = bardSongs[song];
  const ranks = sheet.skillRankHalves.find((s) => s.skillId === cmd.performSkill)?.halves ?? 0;
  if (!cmd.performSkill.startsWith("perform-") && cmd.performSkill !== "perform") return null;
  const modifier = statistic(sheet, "skill." + cmd.performSkill);
  if (modifier === undefined || b.level < spec.level || ranks < spec.ranks * 2) return null;
  const state = classicConditionState(sheet);
  if (
    cmd.action !== "stop" &&
    cmd.action !== "interrupt" &&
    (!state.canAttack || !state.canCheck(cmd.performSkill) || d.combat?.concentration)
  )
    return null;
  const targetIds = cmd.targets.map((t) => t.characterId);
  if (
    cmd.action !== "start" &&
    (!old || old.performSkill !== cmd.performSkill || old.encounterId !== cmd.encounterId)
  )
    return null;
  if (
    (cmd.action === "maintain" || cmd.action === "stop" || cmd.action === "interrupt") &&
    (!old ||
      song !== old.song ||
      JSON.stringify([...targetIds].sort()) !== JSON.stringify([...old.targetIds].sort()))
  )
    return null;
  let next = { ...b };
  const results: Record<string, unknown>[] = [];
  const changed = new Map(targetSheets);
  const save = (targetId: string, s: Classic) => changed.set(targetId, s);
  const revoke = (t: Classic, sourceId: string, leaveRounds: boolean) => {
    const effects = t.details?.bardEffects ?? [];
    const nextEffects = effects.flatMap((e) =>
      e.sourceCharacterId === sourceId && e.id === old?.id
        ? leaveRounds && lingering(e.song)
          ? [{ ...e, expiresRound: cmd.round + 5 }]
          : []
        : [e],
    );
    const hp = t.details?.combat?.hitPoints;
    const removed = effects.filter((e) => !nextEffects.some((n) => n.id === e.id));
    const temp = removed.reduce((n, e) => n + (e.temporaryHp ?? 0), 0);
    return characterSheetSchema.parse({
      ...t,
      details: {
        ...t.details,
        bardEffects: nextEffects,
        conditions: (t.details?.conditions ?? []).filter((c) => c.sourceId !== old?.id),
        ...(temp && hp
          ? {
              combat: {
                ...t.details?.combat,
                hitPoints: { ...hp, temporary: Math.max(0, (hp.temporary ?? 0) - temp) },
              },
            }
          : {}),
      },
    }) as Classic;
  };
  if (cmd.action === "stop" || cmd.action === "interrupt") {
    next = { ...b, active: undefined };
    for (const [uid, t] of targetSheets) save(uid, revoke(t, cmd.characterId, true));
  } else if (cmd.action === "suggest") {
    if (
      inCombat ||
      old?.song !== "fascinate" ||
      !["suggestion", "mass-suggestion"].includes(song) ||
      !cmd.suggestion ||
      cmd.round >= old.expiresRound ||
      (song === "suggestion" && targetIds.length !== 1)
    )
      return null;
    const dc =
      10 +
      Math.floor(b.level / 2) +
      Math.floor((sheet.abilityScores.cha - 10) / 2) +
      abilityFocusBonus(sheet, song);
    for (const [uid, t] of targetSheets) {
      if (
        !old.targetIds.includes(uid) ||
        !cmd.targets.find((x) => x.characterId === uid)?.languageUnderstood ||
        !t.details?.conditions?.some((c) => c.sourceId === old.id && c.conditionId === "fascinated")
      )
        return null;
      const mod = statistic(t, "save.will");
      if (mod === undefined) return null;
      const die = checkDie(roll, 20),
        success = die === 20 || (die !== 1 && die + mod >= dc);
      results.push({
        characterId: uid,
        save: { die, modifier: mod, dc, success },
        suggestion: success ? null : cmd.suggestion,
      });
    }
  } else {
    if (cmd.action === "start") {
      if (
        old ||
        b.musicUsed >= b.level ||
        ["suggestion", "mass-suggestion"].includes(song) ||
        !targetIds.length ||
        ((song === "fascinate" || song === "song-of-freedom") && inCombat)
      )
        return null;
      const max =
        song === "fascinate"
          ? 1 + Math.floor((b.level - 1) / 3)
          : song === "inspire-greatness"
            ? 1 + Math.floor((b.level - 9) / 3)
            : song === "inspire-heroics"
              ? 1 + Math.floor((b.level - 15) / 3)
              : song === "inspire-competence" || song === "song-of-freedom"
                ? 1
                : 20;
      if (targetIds.length > max) return null;
      if (
        cmd.targets.some(
          (t) =>
            !t.canHear ||
            t.distanceFeet > (song === "fascinate" ? 90 : 30) ||
            (["inspire-competence", "fascinate", "song-of-freedom"].includes(song) && !t.canSee) ||
            (["inspire-competence", "song-of-freedom"].includes(song) &&
              t.characterId === cmd.characterId) ||
            ([
              "inspire-courage",
              "inspire-competence",
              "inspire-greatness",
              "inspire-heroics",
              "song-of-freedom",
            ].includes(song) &&
              !t.willing),
        )
      )
        return null;
      if (song === "inspire-competence" && !cmd.skillId) return null;
      next = { ...b, musicUsed: b.musicUsed + 1 };
      if (state.has("deafened") && checkDie(roll, 100) <= 20) {
        const result = characterSheetSchema.parse({ ...sheet, details: { ...d, bard: next } });
        return { sheet: result, targets: [], results: [{ failed: "deafened" }] };
      }
      const duration = song === "fascinate" ? b.level : spec.rounds;
      next.active = {
        id: cmd.operationId,
        song,
        encounterId: cmd.encounterId,
        startRound: cmd.round,
        expiresRound: cmd.round + duration,
        performSkill: cmd.performSkill,
        targetIds,
        lastRound: cmd.round,
        skillId: cmd.skillId,
      };
    } else if (cmd.action === "maintain") {
      if (
        !old ||
        cmd.round <= old.lastRound ||
        cmd.round > old.expiresRound ||
        cmd.targets.some((t) => !t.canHear || t.distanceFeet > (song === "fascinate" ? 90 : 30))
      )
        return null;
      if (spec.concentration && cmd.round !== old.lastRound + 1) return null;
      next.active = { ...old, lastRound: cmd.round };
    } else return null;
    const active = next.active;
    if (!active) return null;
    if (song === "countersong" || song === "fascinate") {
      active.check = checkDie(roll, 20) + modifier;
    }
    for (const [uid, t] of targetSheets) {
      const td = t.details,
        prior = td?.bardEffects ?? [],
        hp = td?.combat?.hitPoints;
      if (
        !td ||
        (song !== "deafening-song" &&
          song !== "countersong" &&
          song !== "song-of-freedom" &&
          td.combat?.immunities?.some((x) => ["mind-affecting", "enchantment"].includes(x)))
      )
        continue;
      let effects = [...prior],
        conditions = [...(td.conditions ?? [])],
        immunities = [...(td.bardFascinationImmunity ?? [])],
        hpNext = hp;
      if (song === "deafening-song") {
        if (cmd.action === "maintain") continue;
        if (
          uid === cmd.characterId ||
          td.combat?.immunities?.some((x) => x === "deafened" || x === "deafness")
        )
          continue;
        const mod = statistic(t, "save.fortitude");
        if (mod === undefined) return null;
        const die = checkDie(roll, 20),
          dc = 10 + Math.floor(b.level / 2) + Math.floor((sheet.abilityScores.cha - 10) / 2),
          success = die === 20 || (die !== 1 && die + mod >= dc);
        results.push({ characterId: uid, save: { die, modifier: mod, dc, success } });
        if (!success) {
          effects = [
            ...prior,
            {
              id: active.id,
              sourceCharacterId: cmd.characterId,
              song,
              encounterId: cmd.encounterId,
              expiresRound: active.expiresRound,
              amount: 0,
            },
          ];
          conditions.push({
            conditionId: "deafened",
            sourceId: active.id,
            managedCondition: true,
            permanent: false,
          });
        }
      } else if (song === "fascinate") {
        if (cmd.action === "maintain") continue;
        if (
          immunities.some(
            (x) => x.sourceCharacterId === cmd.characterId && x.throughDay >= cmd.gameDay,
          )
        )
          continue;
        const mod = statistic(t, "save.will");
        if (mod === undefined) return null;
        const die = checkDie(roll, 20),
          dc = active.check ?? 0,
          success = die === 20 || (die !== 1 && die + mod >= dc);
        results.push({ characterId: uid, save: { die, modifier: mod, dc, success } });
        if (success) {
          immunities = [
            ...immunities.filter((x) => x.sourceCharacterId !== cmd.characterId),
            { sourceCharacterId: cmd.characterId, throughDay: cmd.gameDay },
          ];
        } else {
          effects = [
            ...prior,
            {
              id: active.id,
              sourceCharacterId: cmd.characterId,
              song,
              encounterId: cmd.encounterId,
              expiresRound: active.expiresRound,
              amount: 0,
            },
          ];
          conditions.push({
            conditionId: "fascinated",
            sourceId: active.id,
            managedCondition: true,
            permanent: false,
          });
        }
      } else if (song === "song-of-freedom") {
        if (cmd.round >= active.startRound + 10) {
          const condition = conditions.find(
            (c) => c.conditionId === cmd.freedomConditionId && c.spellCasterLevel !== undefined,
          );
          if (!condition || !cmd.freedomConditionId) return null;
          const die = checkDie(roll, 20),
            dc = 11 + (condition.spellCasterLevel ?? 0),
            success = die + Math.min(15, b.level) >= dc;
          if (success) conditions = conditions.filter((c) => c !== condition);
          results.push({ characterId: uid, check: { die, dc, success } });
          next.active = undefined;
        }
      } else {
        const existing = prior.find((e) => e.id === active.id);
        const amount =
          song === "inspire-courage"
            ? bardProfile(b.level)!.inspireCourage
            : song === "inspire-heroics"
              ? 4
              : song === "inspire-greatness" || song === "inspire-competence"
                ? 2
                : 0;
        if (song === "inspire-heroics" && cmd.round <= active.startRound) continue;
        let temp = existing?.temporaryHp;
        if (song === "inspire-greatness" && !existing) {
          if (!hp || hp.current === undefined || hp.maximum === undefined) return null;
          const con = Math.floor((t.abilityScores.con - 10) / 2);
          temp = Math.max(1, checkDie(roll, 10) + con) + Math.max(1, checkDie(roll, 10) + con);
          // Do not overwrite unrelated temporary HP; only reviewed non-overlapping pool.
          if ((hp.temporary ?? 0) > 0) return null;
          hpNext = { ...hp, temporary: temp };
        }
        effects = [
          ...prior.filter((e) => e.id !== active.id),
          {
            id: active.id,
            sourceCharacterId: cmd.characterId,
            song,
            encounterId: cmd.encounterId,
            expiresRound: lingering(song)
              ? cmd.round + 5
              : Math.min(active.expiresRound, cmd.round + 1),
            amount,
            skillId: active.skillId,
            check: active.check,
            ...(temp !== undefined ? { temporaryHp: temp, bonusHitDice: 2 } : {}),
          },
        ];
      }
      const updated = characterSheetSchema.safeParse({
        ...t,
        details: {
          ...td,
          bardEffects: effects,
          conditions,
          bardFascinationImmunity: immunities,
          ...(hpNext ? { combat: { ...td.combat, hitPoints: hpNext } } : {}),
        },
      });
      if (!updated.success || updated.data.system !== CampaignSystem.Dnd35) return null;
      save(uid, updated.data);
    }
  }
  const self = changed.get(cmd.characterId) ?? sheet;
  const result = characterSheetSchema.safeParse({
    ...self,
    details: { ...self.details, bard: next },
  });
  return result.success
    ? {
        sheet: result.data,
        targets: [...changed]
          .filter(([uid]) => uid !== cmd.characterId)
          .map(([characterId, sheet]) => ({ characterId, sheet })),
        results,
      }
    : null;
}

export function expireBardMusic(
  raw: unknown,
  encounterId: string | null,
  round: number,
  ended: boolean,
  turnId?: string,
  characterId?: string,
) {
  const a = characterSheetSchema.safeParse(raw);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35) return null;
  const s = a.data,
    d = s.details;
  if (!d) return null;
  const effects = d.bardEffects ?? [],
    b = verifiedBard(s),
    active = b?.active;
  const removed = effects.filter(
    (e) =>
      (encounterId === null || e.encounterId === encounterId) && (ended || e.expiresRound <= round),
  );
  const expired =
    active &&
    (encounterId === null || active.encounterId === encounterId) &&
    (ended ||
      active.expiresRound <= round ||
      (bardSongs[active.song].concentration &&
        turnId === characterId &&
        round > active.lastRound + 1));
  if (!removed.length && !expired) return null;
  const hp = d.combat?.hitPoints,
    temp = removed.reduce((n, e) => n + (e.temporaryHp ?? 0), 0);
  const result = characterSheetSchema.safeParse({
    ...s,
    details: {
      ...d,
      ...(expired ? { bard: { ...b, active: undefined } } : {}),
      bardEffects: effects.filter((e) => !removed.includes(e)),
      conditions: (d.conditions ?? []).filter((c) => !removed.some((e) => e.id === c.sourceId)),
      ...(hp && temp
        ? {
            combat: {
              ...d.combat,
              hitPoints: { ...hp, temporary: Math.max(0, (hp.temporary ?? 0) - temp) },
            },
          }
        : {}),
    },
  });
  return result.success ? result.data : null;
}
