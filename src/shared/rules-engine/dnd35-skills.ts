import { breadthOfKnowledge, bladeproofSkin } from "./dnd35-feat-third-ten";
import { nonproficientArmorPenalty } from "./dnd35-feat-first-ten";
import { druidSense } from "./dnd35-druid";
import catalog from "./dnd35-skill-catalog.json";
import {
  CampaignSystem,
  characterSheetSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import { statistic, type RuleStatistic } from "./engine";
import { z } from "zod";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type Ability = keyof Classic["abilityScores"];
type Skill = { ability: Ability | null; trained: boolean; armor: number; source: string };
const skills = catalog.skills as Record<string, Skill>;
const classes: Record<string, { points: number; skills: string[] }> = {
  ...catalog.classes,
  "ec-artificer": {
    points: 4,
    skills: [
      "appraise",
      "concentration",
      "craft",
      "decipher-script",
      "disable-device",
      "knowledge-arcana",
      "knowledge-architecture-and-engineering",
      "knowledge-the-planes",
      "open-lock",
      "profession",
      "search",
      "spellcraft",
      "use-magic-device",
    ],
  },
};
const normalize = (id: string) => id.replace(/^srd35-skill-/, "");
const classKey = (id: string) => id.replace(/^srd35-class-/, "");
const specialties = ["craft", "perform", "profession"];
export function classicSkill(id: string) {
  const key = normalize(id);
  if (Object.prototype.hasOwnProperty.call(skills, key)) return { key, ...skills[key] };
  const parent = specialties.find((x) => key.startsWith(x + "-") && key.length > x.length + 1);
  return parent ? { key, ...skills[parent] } : null;
}
export function isClassicClassSkill(sheet: Classic, classId: string, id: string) {
  const cls = Object.prototype.hasOwnProperty.call(classes, classKey(classId))
      ? classes[classKey(classId)]
      : undefined,
    sk = classicSkill(id);
  if (!cls || !sk) return false;
  const matches = (x: string) =>
    sk.key === x || ((x === "knowledge" || specialties.includes(x)) && sk.key.startsWith(x + "-"));
  if (cls.skills.some(matches)) return true;
  if (classKey(classId) === "psion") {
    const extra: Record<string, string[]> = {
      clairsentience: ["gather-information", "listen", "spot"],
      metacreativity: ["bluff", "disguise", "use-psionic-device"],
      psychokinesis: ["autohypnosis", "disable-device", "intimidate"],
      psychometabolism: ["autohypnosis", "balance", "heal"],
      psychoportation: ["climb", "jump", "ride", "survival", "swim"],
      telepathy: ["bluff", "diplomacy", "gather-information", "sense-motive"],
    };
    const discipline = sheet.details?.psionics?.disciplines?.[0]?.replace(/^srd35-discipline-/, "");
    return (
      !!discipline &&
      Object.prototype.hasOwnProperty.call(extra, discipline) &&
      extra[discipline].includes(sk.key)
    );
  }
  if (classKey(classId) !== "cleric") return false;
  const domains = new Set(
    sheet.details?.spellcasting
      ?.filter((s) => classKey(s.sourceId) === "cleric")
      .flatMap((s) => s.domains ?? []) ?? [],
  );
  return (
    ((domains.has("animal") || domains.has("plant")) && sk.key === "knowledge-nature") ||
    (domains.has("knowledge") && matches("knowledge")) ||
    (domains.has("travel") && sk.key === "survival") ||
    (domains.has("trickery") && ["bluff", "disguise", "hide"].includes(sk.key))
  );
}
export function classicSkillCap(sheet: Classic, id: string) {
  const levels = sheet.details?.advancement?.classLevels ?? [];
  if (
    !levels.length ||
    levels.some((c) => !Object.prototype.hasOwnProperty.call(classes, classKey(c.classId))) ||
    sheet.details?.advancement?.racialHitDice
  )
    return null;
  const level = levels.reduce((n, c) => n + c.level, 0);
  return (level + 3) * (levels.some((c) => isClassicClassSkill(sheet, c.classId, id)) ? 2 : 1);
}
export function classicSkillPointBudget(
  classId: string,
  intModifier: number,
  firstLevel: boolean,
  human: boolean,
) {
  const cls = Object.prototype.hasOwnProperty.call(classes, classKey(classId))
    ? classes[classKey(classId)]
    : undefined;
  if (!cls || !Number.isInteger(intModifier) || intModifier < -50 || intModifier > 50) return null;
  return (Math.max(1, cls.points + intModifier) + (human ? 1 : 0)) * (firstLevel ? 4 : 1);
}
const synergy: Record<string, string[]> = {
  autohypnosis: ["concentration"],
  "knowledge-psionics": ["autohypnosis"],
  psicraft: ["knowledge-psionics"],
  balance: ["tumble"],
  climb: ["use-rope"],
  diplomacy: ["bluff", "sense-motive", "knowledge-nobility-and-royalty"],
  "gather-information": ["knowledge-local"],
  intimidate: ["bluff"],
  jump: ["tumble"],
  ride: ["handle-animal"],
  "sleight-of-hand": ["bluff"],
  spellcraft: ["knowledge-arcana"],
  tumble: ["jump"],
};
export function classicSkillStatistics(
  sheet: Classic,
  modifiers: Record<Ability, number>,
): RuleStatistic[] {
  const rank = new Map(sheet.skillRankHalves.map((x) => [normalize(x.skillId), x.halves]));

  if (rank.size !== sheet.skillRankHalves.length) return [];
  const extra = sheet.details?.skills?.modifiers ?? [];
  const keys = new Set([
    ...Object.keys(skills),
    ...rank.keys(),
    ...extra.map((x) => normalize(x.skillId)),
  ]);
  const result: RuleStatistic[] = [];
  for (const id of keys) {
    const sk = classicSkill(id);
    if (!sk?.ability || id === "knowledge" || specialties.includes(id)) continue;
    const halves = rank.get(id) ?? 0;
    // Context-dependent untrained exceptions (e.g. common knowledge DC 10)
    // are handled through the separately adjudicated DM skill check helper.
    const limitedUntrained =
      halves < 2 &&
      ((id.startsWith("knowledge-") && !breadthOfKnowledge(sheet)) || id === "sleight-of-hand");
    if (
      sk.trained &&
      halves < 2 &&
      !limitedUntrained &&
      !(id.startsWith("knowledge-") && breadthOfKnowledge(sheet))
    )
      continue;
    const cap = classicSkillCap(sheet, id);
    if (cap !== null && halves > cap) continue;
    const recorded = extra.filter((x) => normalize(x.skillId) === id);
    if (recorded.length > 1) continue;
    const e = recorded[0];
    const armor = sheet.details?.skills?.armorCheckPenalty;
    const skin = bladeproofSkin(sheet) ? -2 : 0;
    const penalty = sk.armor
      ? (Math.min(0, armor ?? e?.armorCheckPenalty ?? 0) + skin) *
        (armor === undefined ? 1 : sk.armor)
      : ["str", "dex"].includes(sk.ability)
        ? nonproficientArmorPenalty(sheet)
        : 0;
    result.push(
      statistic("skill." + id, {
        ranks: Math.floor(halves / 2),
        ability: modifiers[sk.ability],
        miscellaneous: e?.miscellaneous ?? 0,
        temporary: e?.temporary ?? 0,
        natureSense: druidSense(sheet, id),
        ...(id.startsWith("knowledge-") && halves >= 2 && breadthOfKnowledge(sheet)
          ? { breadthOfKnowledge: 1 }
          : {}),
        armorCheckPenalty: penalty,
        synergy:
          2 *
          (Object.prototype.hasOwnProperty.call(synergy, id) ? synergy[id] : []).filter(
            (x) =>
              (rank.get(x) ?? 0) >= 10 && (classicSkillCap(sheet, x) ?? 0) >= (rank.get(x) ?? 0),
          ).length,
        ...(limitedUntrained ? { untrainedDcLimit10: 0 } : {}),
      }),
    );
  }
  return result;
}
export const skillPurchaseSchema = z.strictObject({
  classId: z.string().min(1).max(128),
  purchases: z
    .array(
      z.strictObject({
        skillId: z.string().min(1).max(128),
        points: z.number().int().min(1).max(128),
      }),
    )
    .min(1)
    .max(128),
});
export function allocateClassicSkillPoints(raw: unknown, command: unknown) {
  const a = characterSheetSchema.safeParse(raw),
    q = skillPurchaseSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !q.success ||
    a.data.details?.skillRulesMode !== "core-class"
  )
    return null;
  const sheet = a.data,
    adv = sheet.details?.advancement,
    bank = adv?.unspentSkillPoints;
  if (
    bank === undefined ||
    classKey(adv?.skillAllocationClassId ?? "") !== classKey(q.data.classId) ||
    !adv?.classLevels?.some((c) => classKey(c.classId) === classKey(q.data.classId))
  )
    return null;
  const points = q.data.purchases.reduce((sum, p) => sum + p.points, 0);
  if (
    points > bank ||
    new Set(q.data.purchases.map((p) => normalize(p.skillId))).size !== q.data.purchases.length
  )
    return null;
  const ranks = new Map(sheet.skillRankHalves.map((x) => [normalize(x.skillId), x.halves]));
  if (ranks.size !== sheet.skillRankHalves.length) return null;
  for (const p of q.data.purchases) {
    const sk = classicSkill(p.skillId);
    if (!sk?.ability || sk.key === "knowledge" || specialties.includes(sk.key)) return null;
    const cap = classicSkillCap(sheet, sk.key),
      next =
        (ranks.get(sk.key) ?? 0) +
        p.points * (isClassicClassSkill(sheet, q.data.classId, sk.key) ? 2 : 1);
    if (cap === null || next > cap || next > 500) return null;
    ranks.set(sk.key, next);
  }
  const updated = characterSheetSchema.safeParse({
    ...sheet,
    skillRankHalves: [...ranks].map(([skillId, halves]) => ({ skillId, halves })),
    details: { ...sheet.details, advancement: { ...adv, unspentSkillPoints: bank - points } },
  });
  return updated.success ? updated.data : null;
}
// DM-confirmed contextual options. No client-supplied roll or opponent result.
export function resolveClassicSkillAttempt(
  input: {
    modifier: number;
    difficulty: number;
    mode: "roll" | "take-10" | "take-20";
    safe: boolean;
    retrySafe: boolean;
    enoughTime: boolean;
    skillId: string;
  },
  roll: () => number,
) {
  if (
    !Number.isSafeInteger(input.modifier) ||
    !Number.isSafeInteger(input.difficulty) ||
    input.difficulty < 0 ||
    !classicSkill(input.skillId)?.ability
  )
    return null;
  if (
    input.mode !== "roll" &&
    (!input.safe || ["use-magic-device", "use-psionic-device"].includes(normalize(input.skillId)))
  )
    return null;
  if (input.mode === "take-20" && (!input.retrySafe || !input.enoughTime)) return null;
  const die = input.mode === "roll" ? roll() : input.mode === "take-10" ? 10 : 20;
  if (!Number.isInteger(die) || die < 1 || die > 20) return null;
  return {
    roll: die,
    total: die + input.modifier,
    success: die + input.modifier >= input.difficulty,
    timeMultiplier: input.mode === "take-20" ? 20 : 1,
  };
}
export function resolveClassicOpposedSkill(left: number, right: number, roll: () => number) {
  if (!Number.isSafeInteger(left) || !Number.isSafeInteger(right)) return null;
  for (let attempt = 0; attempt < 20; attempt++) {
    const a = roll(),
      b = roll();
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || a > 20 || b < 1 || b > 20)
      return null;
    const l = a + left,
      r = b + right;
    if (l !== r || left !== right)
      return {
        leftRoll: a,
        rightRoll: b,
        leftTotal: l,
        rightTotal: r,
        winner: l === r ? (left > right ? "left" : "right") : l > r ? "left" : "right",
      };
  }
  return null;
}

// Only the campaign DM may confirm a level's skill allocation grant. The
// current permanent INT modifier is sampled once and never recalculates old
// budgets. Later level advancement is a separate workflow.
export const skillGrantSchema = z.strictObject({ classId: z.string().min(1).max(128) });
export function grantClassicSkillPoints(raw: unknown, command: unknown) {
  const a = characterSheetSchema.safeParse(raw),
    q = skillGrantSchema.safeParse(command);
  if (!a.success || a.data.system !== CampaignSystem.Dnd35 || !q.success) return null;
  const sheet = a.data,
    details = sheet.details,
    adv = details?.advancement,
    levels = adv?.classLevels ?? [];
  if (
    !levels.length ||
    adv?.racialHitDice ||
    !levels.some((c) => classKey(c.classId) === classKey(q.data.classId)) ||
    levels.some((c) => !Object.prototype.hasOwnProperty.call(classes, classKey(c.classId))) ||
    new Set(levels.map((c) => classKey(c.classId))).size !== levels.length
  )
    return null;
  const total = levels.reduce((n, c) => n + c.level, 0);
  if (total < 1 || (adv?.skillAllocationLevel ?? 0) >= total || (adv?.unspentSkillPoints ?? 0) > 0)
    return null;
  if (details?.skillRulesMode === "core-class" && (adv?.skillAllocationLevel ?? 0) !== total - 1)
    return null;
  // Fresh characters only. Imported/advanced sheets need explicit migration,
  // not a free re-grant of a historical skill budget.
  if (
    details?.skillRulesMode !== "core-class" &&
    (total !== 1 || sheet.skillRankHalves.some((r) => r.halves > 0))
  )
    return null;
  const int = Math.floor(
    (Math.max(
      0,
      sheet.abilityScores.int +
        (details?.abilities?.inherent?.int ?? 0) -
        (details?.abilities?.drain?.int ?? 0),
    ) -
      10) /
      2,
  );
  const budget = classicSkillPointBudget(
    q.data.classId,
    int,
    total === 1,
    ["human", "srd35-race-human"].includes(details?.identity?.raceId ?? ""),
  );
  if (budget === null) return null;
  const next = characterSheetSchema.safeParse({
    ...sheet,
    details: {
      ...details,
      skillRulesMode: "core-class",
      advancement: {
        ...adv,
        skillAllocationLevel: total,
        skillAllocationClassId: classKey(q.data.classId),
        unspentSkillPoints: budget,
      },
    },
  });
  return next.success ? next.data : null;
}
const languageIds = [
  "abyssal",
  "aquan",
  "auran",
  "celestial",
  "common",
  "draconic",
  "dwarven",
  "elven",
  "giant",
  "gnome",
  "goblin",
  "gnoll",
  "halfling",
  "ignan",
  "infernal",
  "orc",
  "sylvan",
  "terran",
  "undercommon",
] as const;
export const skillLanguageSchema = z.strictObject({
  classId: z.string().min(1).max(128),
  languages: z.array(z.enum(languageIds)).min(1).max(19),
});
export function purchaseClassicLanguages(raw: unknown, command: unknown) {
  const a = characterSheetSchema.safeParse(raw),
    q = skillLanguageSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !q.success ||
    a.data.details?.skillRulesMode !== "core-class"
  )
    return null;
  const sheet = a.data,
    d = sheet.details,
    adv = d?.advancement,
    bank = adv?.unspentSkillPoints;
  if (
    bank === undefined ||
    classKey(adv?.skillAllocationClassId ?? "") !== classKey(q.data.classId) ||
    new Set(q.data.languages).size !== q.data.languages.length
  )
    return null;
  const existing = d?.identity?.languages ?? [];
  if (
    q.data.languages.some((l) => existing.includes(l) || existing.includes("srd35-language-" + l))
  )
    return null;
  const cost =
    q.data.languages.length *
    (isClassicClassSkill(sheet, q.data.classId, "speak-language") ? 1 : 2);
  if (cost > bank) return null;
  const next = characterSheetSchema.safeParse({
    ...sheet,
    details: {
      ...d,
      identity: { ...d?.identity, languages: [...existing, ...q.data.languages] },
      advancement: { ...adv, unspentSkillPoints: bank - cost },
    },
  });
  return next.success ? next.data : null;
}
export const skillAllocationCommandSchema = z.discriminatedUnion("action", [
  skillGrantSchema.extend({ action: z.literal("grant") }),
  skillPurchaseSchema.extend({ action: z.literal("allocate") }),
  skillLanguageSchema.extend({ action: z.literal("language") }),
]);
export const skillAllocationRequestSchema = z.strictObject({
  characterId: z.string().min(1).max(128),
  expectedRevision: z.number().int().positive(),
  expectedBranch: z.number().int().nonnegative(),
  command: skillAllocationCommandSchema,
});
