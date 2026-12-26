import { withoutOpposedPsionicInsight } from "./dnd35-feat-fourth-ten";
import { combatCastingBonus } from "./dnd35-feat-fifth-sixth";
import { psionicContextBonus } from "./dnd35-psionic-feats";
import { availablePowerPoints } from "./dnd35-weapon-properties";
import { familiarMasterBonus } from "./dnd35-sorcerer";
import {
  verifiedRanger,
  rangerTerrain,
  rangerFavoredSkill,
  rangerTrackContextSchema,
  rangerTrackDifficulty,
} from "./dnd35-ranger";
import { verifiedDruid } from "./dnd35-druid";
import { skillEffectTargetSchema } from "./dnd35-skill-effects";
import { z } from "zod";
import { CampaignSystem, characterSheetSchema } from "@/shared/schemas/campaign-persistence";
import { campaignRulesEngine } from "./index";
import {
  classicSkill,
  classicSkillCap,
  resolveClassicOpposedSkill,
  resolveClassicSkillAttempt,
} from "./dnd35-skills";

const id = z.string().min(1).max(128);
const taskId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/);
export const classicSkillActionSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  characterId: id,
  expectedRevision: z.number().int().positive(),
  skillId: id,
  task: taskId,
  mode: z.enum(["roll", "take-10", "take-20"]).default("roll"),
  safe: z.boolean().default(false),
  usePsionicFocus: z.literal(true).optional(),
  luckReroll: z.literal(true).optional(),
  retrySafe: z.boolean().default(false),
  enoughTime: z.boolean().default(false),
  context: z
    .strictObject({
      difficulty: z.number().int().min(0).max(1000).optional(),
      psionicDiscipline: z
        .enum([
          "clairsentience",
          "metacreativity",
          "psychokinesis",
          "psychometabolism",
          "psychoportation",
          "telepathy",
        ])
        .optional(),
      powerLevel: z.number().int().min(0).max(9).optional(),
      manifesterLevel: z.number().int().min(1).max(200).optional(),
      damage: z.number().int().min(0).max(900).optional(),
      spellLevel: z.number().int().min(0).max(9).optional(),
      casterLevel: z.number().int().min(1).max(100).optional(),
      hitDice: z.number().int().min(1).max(100).optional(),
      distanceFeet: z.number().int().min(1).max(100).optional(),
      animalKind: z.enum(["animal", "magical-beast"]).optional(),
      animalIntelligence: z.number().int().min(1).max(2).optional(),
      standingJump: z.boolean().optional(),
      naturalTerrain: z.boolean().optional(),
      magicalTerrain: z.boolean().optional(),
      observed: z.boolean().optional(),
      cover: z.boolean().optional(),
      trackingSpeed: z.enum(["half", "normal", "double"]).optional(),
      trail: rangerTrackContextSchema.optional(),
      light: z.enum(["bright", "shadow"]).optional(),
      toolQuality: z.enum(["ordinary", "masterwork", "improvised"]).optional(),
      specialtyMatched: z.boolean().optional(),
    })
    .default({}),
  effectTarget: skillEffectTargetSchema.optional(),
  opponent: z.strictObject({ characterId: id, revision: z.number().int().positive() }).optional(),
});
type Command = z.infer<typeof classicSkillActionSchema>;
type Context = Command["context"];
type Task = {
  dc?: number;
  formula?: (c: Context) => number | undefined;
  opposed?: string;
  retry?: boolean;
  take10?: boolean;
  trained?: boolean;
  tools?: boolean;
  synergy?: string;
  time?: string;
};
const fixed = (dc: number, extra: Omit<Task, "dc"> = {}): Task => ({ dc, ...extra });
const ctx = (extra: Omit<Task, "formula"> = {}): Task => ({
  formula: (c) => c.difficulty,
  ...extra,
});
const spell = (offset: number, extra: Omit<Task, "formula"> = {}): Task => ({
  formula: (c) => (c.spellLevel === undefined ? undefined : offset + c.spellLevel),
  ...extra,
});
const power = (offset: number, extra: Omit<Task, "formula"> = {}): Task => ({
  formula: (c) => (c.powerLevel === undefined ? undefined : offset + c.powerLevel),
  ...extra,
});
const opposed = (skill: string): Task => ({ opposed: skill, take10: false, retry: false });
const jump = (factor: number): Task => ({
  formula: (c) =>
    c.distanceFeet === undefined ? undefined : c.distanceFeet * factor * (c.standingJump ? 2 : 1),
  retry: false,
});
const table: Readonly<Record<string, Readonly<Record<string, Task>>>> = {
  autohypnosis: {
    "ignore-wound": fixed(18, { retry: false }),
    memorize: fixed(15, { retry: true }),
    recall: fixed(15, { retry: true }),
    "resist-dying": fixed(20, { retry: false, take10: false }),
    "resist-fear": ctx({ retry: false, take10: false }),
    "tolerate-poison": ctx({ retry: false, take10: false }),
    willpower: fixed(20, { retry: false, take10: false }),
  },
  psicraft: {
    "identify-manifestation": power(15, { retry: false }),
    "identify-aura": power(15, { retry: false }),
    "identify-nonpower-aura": {
      formula: (c) =>
        c.manifesterLevel === undefined ? undefined : 15 + Math.floor(c.manifesterLevel / 2),
      retry: false,
    },
    "address-power-stone": power(15, { retry: false, synergy: "use-psionic-device" }),
    "identify-existing-power": power(20, { retry: false }),
    "identify-psionic-material": power(20, { retry: false }),
    "identify-targeted-power": power(25, { retry: false }),
    "identify-tattoo": fixed(25, { retry: false }),
    "anchor-diagram": fixed(20, { retry: false }),
    "unusual-effect": {
      formula: (c) => (c.difficulty === undefined || c.difficulty < 30 ? undefined : c.difficulty),
      retry: false,
    },
  },
  "use-psionic-device": {
    "activate-blindly": fixed(25, { take10: false, retry: false }),
    "address-power-stone": power(25, { take10: false, retry: false, synergy: "psicraft" }),
    "use-dorje": fixed(20, { take10: false, retry: false }),
    "use-power-stone": {
      formula: (c) => (c.manifesterLevel === undefined ? undefined : 20 + c.manifesterLevel),
      take10: false,
      retry: false,
      synergy: "psicraft",
    },
    "emulate-ability": power(25, { take10: false, retry: false }),
    "emulate-class": fixed(20, { take10: false, retry: false }),
    "emulate-race": fixed(25, { take10: false, retry: false }),
    "emulate-alignment": fixed(30, { take10: false, retry: false }),
  },
  appraise: {
    "common-item": fixed(12, { retry: false }),
    "rare-item": ctx({ retry: false }),
    "crafted-item": ctx({ synergy: "craft", retry: false }),
  },
  balance: {
    "wide-ledge": fixed(10),
    "narrow-ledge": fixed(15),
    "very-narrow-ledge": fixed(20),
    "difficult-surface": fixed(10),
  },
  bluff: {
    deceive: opposed("sense-motive"),
    feint: ctx({ retry: false }),
    "secret-message": ctx({ retry: false }),
  },
  climb: {
    "easy-slope": fixed(0, { retry: false }),
    "knotted-rope": fixed(5),
    "rough-holds": fixed(10),
    "adequate-holds": fixed(15),
    "difficult-wall": fixed(20),
    "rough-wall": fixed(25),
  },
  concentration: {
    "cast-defensively": spell(15, { retry: false }),
    "cast-grappled": spell(20, { retry: false }),
    "cast-pinned": spell(20, { retry: false }),
    distracted: ctx({ retry: false }),
    "manifest-defensively": power(15, { retry: false, take10: false }),
    "manifest-without-display": power(15, { retry: false }),
    "manifest-entangled": power(15, { retry: false }),
    "manifest-grappled": power(20, { retry: false }),
    "manifest-injury": {
      formula: (c) =>
        c.powerLevel === undefined || c.damage === undefined
          ? undefined
          : 10 + c.damage + c.powerLevel,
      retry: false,
    },
    "manifest-continuous-damage": {
      formula: (c) =>
        c.powerLevel === undefined || c.damage === undefined
          ? undefined
          : 10 + Math.floor(c.damage / 2) + c.powerLevel,
      retry: false,
    },
    "manifest-distraction": {
      formula: (c) =>
        c.difficulty === undefined || c.powerLevel === undefined
          ? undefined
          : c.difficulty + c.powerLevel,
      retry: false,
    },
    "gain-psionic-focus": fixed(20, { retry: false }),
  },
  craft: { "produce-item": ctx({ tools: true, retry: false }) },
  "decipher-script": {
    "simple-text": fixed(20, { retry: false }),
    "standard-text": fixed(25, { retry: false }),
    "complex-text": fixed(30, { retry: false }),
  },
  diplomacy: { "influence-attitude": ctx({ retry: false }), negotiate: opposed("diplomacy") },
  "disable-device": {
    simple: fixed(10, { tools: true, retry: false }),
    tricky: fixed(15, { tools: true, retry: false }),
    difficult: fixed(20, { tools: true, retry: false }),
    wicked: fixed(25, { tools: true, retry: false }),
  },
  disguise: {
    impersonate: { ...opposed("spot"), synergy: "bluff" },
    "new-appearance": ctx({ retry: false }),
  },
  "escape-artist": {
    "escape-manacles": fixed(30, { retry: true }),
    "tight-space": fixed(30, { retry: true }),
    "escape-bonds": opposed("use-rope"),
  },
  forgery: { "verify-document": opposed("forgery") },
  "gather-information": { "general-information": fixed(10), "specific-information": ctx() },
  "handle-animal": {
    handle: fixed(10, { retry: false }),
    push: fixed(25, { retry: false }),
    "teach-trick": ctx({ retry: false }),
    "rear-wild": {
      formula: (c) => (c.hitDice === undefined ? undefined : 15 + c.hitDice),
      retry: false,
    },
  },
  heal: {
    "first-aid": fixed(15, { retry: false }),
    "long-term-care": fixed(15, { retry: false }),
    "treat-poison": ctx({ retry: false }),
    "treat-disease": ctx({ retry: false }),
  },
  hide: { conceal: opposed("spot") },
  intimidate: { influence: ctx({ retry: false }) },
  jump: { "long-jump": jump(1), "high-jump": jump(4) },
  knowledge: {
    common: fixed(10, { retry: false }),
    basic: fixed(15, { retry: false }),
    complex: ctx({ retry: false }),
    "identify-creature": {
      formula: (c) => (c.hitDice === undefined ? undefined : 10 + c.hitDice),
      retry: false,
    },
  },
  listen: {
    "hear-speaking": fixed(0),
    "hear-whisper": fixed(15),
    "detect-stealth": opposed("move-silently"),
    "hear-sound": ctx(),
  },
  "move-silently": { sneak: opposed("listen") },
  "open-lock": {
    "simple-lock": fixed(20, { tools: true, retry: true }),
    "average-lock": fixed(25, { tools: true, retry: true }),
    "good-lock": fixed(30, { tools: true, retry: true }),
    "amazing-lock": fixed(40, { tools: true, retry: true }),
  },
  perform: {
    routine: fixed(10, { tools: true, retry: false }),
    enjoyable: fixed(15, { tools: true, retry: false }),
    great: fixed(20, { tools: true, retry: false }),
    memorable: fixed(25, { tools: true, retry: false }),
    extraordinary: fixed(30, { tools: true, retry: false }),
  },
  profession: { "practice-trade": ctx({ retry: false }) },
  ride: {
    guide: fixed(5),
    "stay-mounted": fixed(5),
    cover: fixed(15),
    leap: fixed(15),
    "soft-fall": fixed(15),
    spur: fixed(15),
    "fight-with-warhorse": fixed(10),
    "control-in-battle": fixed(20),
    "fast-mount": fixed(20),
  },
  search: {
    "find-item": fixed(10, { retry: true }),
    "secret-door": fixed(20, { retry: true, synergy: "knowledge-architecture-and-engineering" }),
    "hidden-door": fixed(30, { retry: true, synergy: "knowledge-architecture-and-engineering" }),
    "find-trap": ctx({ retry: true }),
  },
  "sense-motive": {
    hunch: fixed(20, { retry: false }),
    "detect-enchantment": fixed(25, { retry: false }),
    "detect-domination": fixed(15, { retry: false }),
    "detect-bluff": opposed("bluff"),
  },
  "sleight-of-hand": {
    "conceal-small-object": fixed(10),
    "lift-small-object": fixed(20, { retry: false }),
    "avoid-notice": opposed("spot"),
  },
  spellcraft: {
    "identify-cast": spell(15, { retry: false }),
    "identify-existing": spell(20, { retry: false }),
    "learn-spell": spell(15, { retry: false }),
    "identify-potion": fixed(25, { retry: false }),
    "decipher-spell": spell(20, { retry: false }),
  },
  spot: { "detect-hidden": opposed("hide"), "detect-disguise": opposed("disguise"), notice: ctx() },
  survival: {
    forage: fixed(10, { retry: false }),
    "avoid-hazard": fixed(15, { synergy: "knowledge-geography", retry: false }),
    navigate: fixed(15, { synergy: "knowledge-geography", retry: false }),
    weather: fixed(15, { retry: false }),
    track: ctx({ retry: false }),
  },
  swim: { calm: fixed(10), rough: fixed(15), stormy: fixed(20, { take10: false, retry: false }) },
  tumble: {
    "avoid-opponent": fixed(15, { retry: false }),
    "pass-occupied": fixed(25, { retry: false }),
  },
  "use-magic-device": {
    "activate-blindly": fixed(25, { take10: false, retry: false }),
    "use-wand": fixed(20, { take10: false, retry: false }),
    "use-scroll": {
      formula: (c) => (c.casterLevel === undefined ? undefined : 20 + c.casterLevel),
      take10: false,
      retry: false,
      synergy: "spellcraft",
    },
    "decipher-spell": spell(25, { take10: false, retry: false, synergy: "decipher-script" }),
    "emulate-class": fixed(20, { take10: false, retry: false }),
    "emulate-race": fixed(25, { take10: false, retry: false }),
    "emulate-alignment": fixed(30, { take10: false, retry: false }),
  },
  "use-rope": {
    "firm-knot": fixed(10, { retry: true }),
    "special-knot": fixed(15, { retry: true }),
    "one-handed-knot": fixed(15, { retry: true }),
    splice: fixed(15, { retry: true }),
    bind: opposed("escape-artist"),
  },
};
export function classicSkillTasks() {
  return Object.entries(table).flatMap(([skill, tasks]) =>
    Object.keys(tasks).map((task) => ({ skill, task })),
  );
}
const family = (id: string) =>
  ["knowledge", "craft", "perform", "profession"].find((k) => id.startsWith(k + "-")) ?? id;
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
export function resolveClassicSkillAction(
  raw: unknown,
  command: unknown,
  other: unknown,
  roll: () => number,
  trustedDifficulty?: number,
) {
  const a = characterSheetSchema.safeParse(raw),
    q = classicSkillActionSchema.safeParse(command);
  if (
    !a.success ||
    a.data.system !== CampaignSystem.Dnd35 ||
    !q.success ||
    a.data.details?.skillRulesMode !== "core-class"
  )
    return null;
  const d = q.data;
  if (d.skillId === "wild-empathy") {
    if (d.usePsionicFocus) return null;
    const druid = verifiedDruid(a.data),
      ranger = verifiedRanger(a.data);
    if (
      (!ranger && (!druid || druid.exDruid)) ||
      d.task !== "influence-attitude" ||
      d.mode !== "roll" ||
      d.opponent ||
      !d.enoughTime ||
      !d.context.animalKind ||
      d.context.distanceFeet === undefined ||
      d.context.distanceFeet > 30 ||
      (d.context.animalKind === "magical-beast" && !d.context.animalIntelligence)
    )
      return null;
    const stat = campaignRulesEngine
      .evaluate(pin, a.data)
      ?.statistics.find((x) => x.key === "skill.wild-empathy");
    if (!stat || stat.components.some((x) => x.key === "conditionCheckBlocked")) return null;
    const modifier = stat.value - (d.context.animalKind === "magical-beast" ? 4 : 0),
      n = roll();
    if (!Number.isInteger(n) || n < 1 || n > 20) return null;
    return {
      skillId: "wild-empathy",
      task: d.task,
      mode: d.mode,
      modifier,
      roll: n,
      total: n + modifier,
      difficulty: 0,
      success: true,
      timeMultiplier: 1,
    };
  }
  const s = classicSkill(d.skillId);
  if (!s?.ability) return null;
  const tasks = Object.prototype.hasOwnProperty.call(table, family(s.key))
    ? table[family(s.key)]
    : undefined;
  const task =
    tasks && Object.prototype.hasOwnProperty.call(tasks, d.task) ? tasks[d.task] : undefined;
  if (
    !task ||
    (!task.tools && d.context.toolQuality) ||
    (!task.synergy && d.context.specialtyMatched)
  )
    return null;
  const opposedSheet = task.opposed ? characterSheetSchema.safeParse(other) : undefined;
  const evaluatedActor =
    opposedSheet?.success && opposedSheet.data.system === CampaignSystem.Dnd35
      ? withoutOpposedPsionicInsight(a.data, opposedSheet.data)
      : a.data;
  const stat = campaignRulesEngine
    .evaluate(pin, evaluatedActor)
    ?.statistics.find((x) => x.key === "skill." + s.key);
  if (!stat || stat.components.some((c) => c.key === "conditionCheckBlocked")) return null;
  let modifier = stat.value;
  const recordedFeats = a.data.details?.feats;
  const feat = (name: string) =>
    recordedFeats?.some((f) => f.featId.replace(/^srd35-feat-/, "") === name);
  if (
    a.data.details?.featRulesMode !== "derived" &&
    ["psicraft", "use-psionic-device"].includes(s.key) &&
    feat("psionic-affinity")
  )
    modifier += 2;
  if (
    s.key === "psicraft" &&
    d.context.psionicDiscipline &&
    a.data.details?.advancement?.classLevels?.some(
      (c) => c.classId.replace(/^srd35-class-/, "") === "psion",
    ) &&
    a.data.details?.psionics?.disciplines?.length === 1 &&
    a.data.details.psionics.disciplines[0].replace(/^srd35-discipline-/, "") ===
      d.context.psionicDiscipline
  )
    modifier += 2;
  if (s.key === "concentration")
    modifier += psionicContextBonus(a.data, d.task) + combatCastingBonus(a.data, d.task);
  if (
    s.key === "concentration" &&
    d.task === "gain-psionic-focus" &&
    !availablePowerPoints(a.data.details?.psionics)
  )
    return null;
  if (
    s.key === "concentration" &&
    d.task === "gain-psionic-focus" &&
    a.data.details?.psionics?.psionicFocus
  )
    return null;
  if (
    d.usePsionicFocus &&
    (s.key !== "concentration" ||
      d.task === "gain-psionic-focus" ||
      d.mode !== "roll" ||
      d.luckReroll ||
      d.opponent ||
      !a.data.details?.psionics?.psionicFocus ||
      !availablePowerPoints(a.data.details.psionics))
  )
    return null;
  const psionicStoneSynergy = task.synergy && ["psicraft", "use-psionic-device"].includes(s.key);
  if (
    psionicStoneSynergy &&
    task.synergy &&
    a.data.skillRankHalves.some(
      (r) =>
        r.skillId.replace(/^srd35-skill-/, "") === task.synergy &&
        r.halves >= 10 &&
        (classicSkillCap(
          a.data as Extract<typeof a.data, { system: CampaignSystem.Dnd35 }>,
          r.skillId,
        ) ?? 0) >= r.halves,
    )
  )
    modifier += 2;
  if (d.context.light && s.key === "spot")
    modifier +=
      familiarMasterBonus(a.data, "skill.spot", d.context.light) -
      familiarMasterBonus(a.data, "skill.spot");
  const terrain = rangerTerrain(a.data, d.context);
  if (s.key === "survival" && d.task === "track") modifier += terrain.trackingPenalty;
  if (
    s.key === "hide" &&
    d.task === "conceal" &&
    (d.context.cover !== undefined || d.context.observed !== undefined) &&
    !terrain.hideAllowed
  )
    return null;
  if (other && d.opponent) {
    const target = characterSheetSchema.safeParse(other);
    if (target.success && target.data.system === CampaignSystem.Dnd35)
      modifier += rangerFavoredSkill(a.data, s.key, target.data);
  }

  if (task.tools && d.context.toolQuality)
    modifier +=
      d.context.toolQuality === "masterwork" ? 2 : d.context.toolQuality === "improvised" ? -2 : 0;
  if (task.synergy && d.context.specialtyMatched && !psionicStoneSynergy) {
    const ranks = a.data.skillRankHalves;
    if (
      ranks.some(
        (r) =>
          (r.skillId === task.synergy || r.skillId.startsWith(task.synergy + "-")) &&
          r.halves >= 10,
      )
    )
      modifier += 2;
  }
  if (task.opposed) {
    const b = characterSheetSchema.safeParse(other);
    if (
      !d.opponent ||
      d.opponent.characterId === d.characterId ||
      d.mode !== "roll" ||
      !b.success ||
      b.data.system !== CampaignSystem.Dnd35 ||
      b.data.details?.skillRulesMode !== "core-class"
    )
      return null;
    const opp = campaignRulesEngine
      .evaluate(pin, withoutOpposedPsionicInsight(b.data, a.data))
      ?.statistics.find((x) => x.key === "skill." + task.opposed);
    if (
      !opp ||
      opp.components.some((c) => c.key === "conditionCheckBlocked") ||
      stat.components.some((x) => x.key === "untrainedDcLimit10") ||
      opp.components.some((x) => x.key === "untrainedDcLimit10")
    )
      return null;
    const r = resolveClassicOpposedSkill(modifier, opp.value, roll);
    return r
      ? {
          skillId: s.key,
          task: d.task,
          mode: d.mode,
          modifier,
          roll: r.leftRoll,
          total: r.leftTotal,
          difficulty: r.rightTotal,
          success: r.winner === "left",
          opposed: {
            skillId: task.opposed,
            modifier: opp.value,
            roll: r.rightRoll,
            total: r.rightTotal,
          },
          timeMultiplier: 1,
        }
      : null;
  }
  if (
    (d.opponent &&
      !(
        verifiedRanger(a.data) &&
        ["bluff", "listen", "sense-motive", "spot", "survival"].includes(s.key) &&
        other
      )) ||
    (d.mode !== "roll" && task.take10 === false) ||
    (d.mode === "take-20" && !task.retry)
  )
    return null;
  const trail = d.context.trail;
  if (trail && (s.key !== "survival" || d.task !== "track")) return null;
  const trailDc = trail ? rangerTrackDifficulty(trail) : undefined;
  if (trail && trailDc === null) return null;
  const dc = trustedDifficulty ?? trailDc ?? task.dc ?? task.formula?.(d.context);
  if (
    s.key === "survival" &&
    d.task === "track" &&
    dc !== undefined &&
    dc > 10 &&
    !a.data.details?.feats?.some((f) => f.featId.replace(/^srd35-feat-/, "") === "track") &&
    trail
  )
    return null;
  if (
    dc === undefined ||
    !Number.isInteger(dc) ||
    dc < 0 ||
    dc > 1000 ||
    (stat.components.some((x) => x.key === "untrainedDcLimit10") && dc > 10)
  )
    return null;
  const result = resolveClassicSkillAttempt(
    {
      modifier,
      difficulty: dc,
      mode: d.mode,
      safe: d.safe,
      retrySafe: d.retrySafe,
      enoughTime: d.enoughTime,
      skillId: s.key,
    },
    d.usePsionicFocus ? () => 15 : roll,
  );
  if (!result) return null;
  return { skillId: s.key, task: d.task, mode: d.mode, modifier, difficulty: dc, ...result };
}
