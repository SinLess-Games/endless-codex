import { z } from "zod";
import {
  CampaignSystem,
  characterSheetSchema,
  type skillWorldRecordSchema,
  campaignProgressDocumentSchema,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
type World = z.infer<typeof skillWorldRecordSchema>;
type Progress = z.infer<typeof campaignProgressDocumentSchema>;
export const skillEffectTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("patient"),
    characterId: z.string().min(1).max(128),
    revision: z.number().int().positive(),
    rest: z.enum(["eight-hours", "full-day"]).optional(),
    restDay: z.number().int().min(1).optional(),
    suppliesConfirmed: z.boolean().optional(),
  }),
  z.strictObject({
    kind: z.literal("world"),
    recordId: z.uuid(),
    progressRevision: z.number().int().nonnegative(),
    workPeriod: z.enum(["day", "week"]).optional(),
    elapsedThroughDay: z.number().int().min(1).optional(),
  }),
]);
export type SkillEffectTarget = z.infer<typeof skillEffectTargetSchema>;
type Check = {
  skillId: string;
  task: string;
  total: number;
  difficulty: number;
  success: boolean;
  mode: string;
};
const attitudes = ["hostile", "unfriendly", "indifferent", "friendly", "helpful"] as const;
// Thresholds reflect initial-to-final NPC attitude table; unavailable worse
// attitudes remain unavailable.
const thresholds = [
  [-Infinity, 20, 25, 35, 50],
  [-Infinity, 5, 15, 25, 40],
  [Infinity, -Infinity, 1, 15, 30],
  [Infinity, Infinity, -Infinity, 1, 20],
  [Infinity, Infinity, Infinity, -Infinity, 1],
];
export function classicNpcAttitude(initial: (typeof attitudes)[number], total: number) {
  const row = thresholds[attitudes.indexOf(initial)];
  if (!row || !Number.isSafeInteger(total)) return null;
  for (let i = row.length - 1; i >= 0; i--) if (total >= row[i]) return attitudes[i];
  return null;
}
export function skillEffectDifficulty(
  target: SkillEffectTarget,
  record: World | undefined,
  skillId: string,
  task: string,
): number | undefined {
  if (target.kind !== "world" || !record) return undefined;
  if (
    record.kind === "npc" &&
    ["diplomacy", "wild-empathy"].includes(skillId) &&
    task === "influence-attitude"
  )
    return 0;
  if (
    record.kind === "obstacle" &&
    ((skillId === "search" && ["find-trap", "secret-door", "hidden-door"].includes(task)) ||
      (skillId === "open-lock" && task.endsWith("-lock")) ||
      (skillId === "disable-device" && ["simple", "tricky", "difficult", "wicked"].includes(task)))
  )
    return record.difficulty;
  if (record.kind === "craft" && skillId === record.skillId && task === "produce-item")
    return record.difficulty;
  return undefined;
}
export function applyClassicSkillEffect(input: {
  check: Check;
  target: SkillEffectTarget;
  actor: Classic;
  actorId: string;
  patient?: unknown;
  progress?: Progress;
  record?: World;
}): { patient?: CharacterSheet; progress?: Progress; effect: Record<string, unknown> } | null {
  const { check, target } = input;
  if (target.kind === "patient") {
    if (
      check.skillId !== "heal" ||
      !["first-aid", "long-term-care"].includes(check.task) ||
      target.characterId === input.actorId
    )
      return null;
    const a = characterSheetSchema.safeParse(input.patient);
    if (!a.success || a.data.system !== CampaignSystem.Dnd35) return null;
    const sheet = a.data,
      d = sheet.details,
      hp = d?.combat?.hitPoints;
    if (
      !hp ||
      hp.current === undefined ||
      hp.maximum === undefined ||
      hp.current <= -10 ||
      hp.current > hp.maximum
    )
      return null;
    if (check.task === "first-aid") {
      if (hp.current >= 0 || hp.stable || target.rest) return null;
      return {
        patient: check.success
          ? characterSheetSchema.parse({
              ...sheet,
              details: { ...d, combat: { ...d?.combat, hitPoints: { ...hp, stable: true } } },
            })
          : undefined,
        effect: { kind: "first-aid", stable: check.success, hitPoints: hp.current },
      };
    }
    if (
      !target.rest ||
      !target.restDay ||
      target.restDay <= (hp.lastCareDay ?? 0) ||
      !target.suppliesConfirmed ||
      (hp.current < 0 && !hp.stable)
    )
      return null;
    const level =
      (d?.advancement?.classLevels ?? []).reduce((n, c) => n + c.level, 0) +
      (d?.advancement?.racialHitDice ?? 0);
    if (level < 1) return null;
    const factor = target.rest === "full-day" ? 4 : 2;
    if (!check.success) return { effect: { kind: "long-term-care", healed: 0 } };
    const current = Math.min(
      Math.max(hp.current, hp.maximum - (hp.cursedWound ?? 0)),
      hp.current + level * factor,
    );
    const damage = Object.fromEntries(
      Object.entries(d?.abilities?.damage ?? {}).map(([k, v]) => [k, Math.max(0, v - factor)]),
    );
    return {
      patient: characterSheetSchema.parse({
        ...sheet,
        details: {
          ...d,
          abilities: { ...d?.abilities, damage },
          combat: {
            ...d?.combat,
            hitPoints: {
              ...hp,
              current,
              lastCareDay: target.restDay,
              ...(current >= 0 ? { stable: undefined } : {}),
            },
          },
        },
      }),
      effect: {
        kind: "long-term-care",
        healed: current - hp.current,
        abilityDamageRecoveredPerAbility: factor,
      },
    };
  }
  const record = input.record,
    progress = input.progress;
  if (!record || !progress || record.id !== target.recordId) return null;
  let next: World, effect: Record<string, unknown>;
  if (
    record.kind === "npc" &&
    ["diplomacy", "wild-empathy"].includes(check.skillId) &&
    check.task === "influence-attitude"
  ) {
    const attitude = classicNpcAttitude(record.attitude, check.total);
    if (!attitude) return null;
    next = { ...record, attitude };
    effect = { kind: "npc-attitude", previous: record.attitude, attitude };
  } else if (record.kind === "obstacle") {
    let state = record.state;
    if (
      check.skillId === "search" &&
      ["find-trap", "secret-door", "hidden-door"].includes(check.task) &&
      state === "hidden"
    ) {
      if ((check.task === "find-trap") !== (record.obstacle === "trap")) return null;
      if (check.success) state = "found";
    } else if (
      check.skillId === "open-lock" &&
      check.task.endsWith("-lock") &&
      record.obstacle === "lock" &&
      state === "found"
    ) {
      if (check.success) state = "open";
    } else if (
      check.skillId === "disable-device" &&
      record.obstacle === "trap" &&
      state === "found"
    ) {
      if (check.success) state = "disabled";
      else if (check.difficulty - check.total >= 5) state = "triggered";
    } else return null;
    next = { ...record, state };
    effect = { kind: "obstacle", previous: record.state, state };
  } else if (
    record.kind === "craft" &&
    check.skillId === record.skillId &&
    check.task === "produce-item"
  ) {
    if (
      record.characterId !== input.actorId ||
      record.status !== "active" ||
      !record.materialsPaid ||
      !target.workPeriod ||
      !target.elapsedThroughDay ||
      target.elapsedThroughDay <
        (record.lastWorkedDay ?? 0) + (target.workPeriod === "week" ? 7 : 1) ||
      check.mode === "take-20"
    )
      return null;
    const progressCopper = Math.min(
      record.priceCopper,
      record.progressCopper +
        (check.success
          ? check.total * record.difficulty * (target.workPeriod === "week" ? 10 : 1)
          : 0),
    );
    const status = progressCopper >= record.priceCopper ? "completed" : "active";
    const ruined = !check.success && check.difficulty - check.total >= 5;
    next = {
      ...record,
      progressCopper,
      status,
      materialsPaid: !ruined,
      lastWorkedDay: target.elapsedThroughDay,
    };
    effect = {
      kind: "craft-progress",
      progressCopper,
      status,
      materialsRuined: ruined,
      ...(status === "completed"
        ? { itemId: record.itemId, itemRevision: record.itemRevision }
        : {}),
    };
  } else if (
    record.kind === "journey" &&
    record.characterId === input.actorId &&
    record.status === "active" &&
    (["climb", "swim", "jump", "balance", "tumble"].includes(check.skillId) ||
      (check.skillId === "survival" && check.task === "track" && !!input.actor.details?.ranger))
  ) {
    // Any movement distance must come from a DM-authored journey; do not invent
    // map geometry from a check. Success completes the confirmed segment.
    next = { ...record, status: check.success ? "completed" : "active" };
    effect = {
      kind: "journey",
      distanceFeet: check.success ? record.distanceFeet : 0,
      status: next.status,
    };
  } else return null;
  const updated = campaignProgressDocumentSchema.safeParse({
    ...progress,
    skillWorld: progress.skillWorld?.map((r) => (r.id === record.id ? next : r)),
  });
  if (!updated.success) return null;
  return { progress: updated.data, effect };
}
