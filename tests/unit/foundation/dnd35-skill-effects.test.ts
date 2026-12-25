import { expect, it } from "vitest";
import {
  CampaignSystem,
  characterSheetSchema,
  newBuiltInSheet,
  skillWorldRecordSchema,
} from "@/shared/schemas/campaign-persistence";
import {
  applyClassicSkillEffect,
  classicNpcAttitude,
  skillEffectDifficulty,
} from "@/shared/rules-engine/dnd35-skill-effects";
const actor = characterSheetSchema.parse({
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  details: {
    skillRulesMode: "core-class",
    advancement: { classLevels: [{ classId: "rogue", level: 3 }] },
  },
});
if (actor.system !== CampaignSystem.Dnd35) throw Error("fixture");
const uid = "00000000-0000-4000-8000-000000000001",
  base = {
    actor,
    actorId: "actor",
    check: {
      skillId: "heal",
      task: "first-aid",
      total: 15,
      difficulty: 15,
      success: true,
      mode: "roll",
    },
  };
const patient = {
  ...actor,
  details: {
    ...actor.details,
    abilities: { damage: { str: 5, dex: 2 } },
    combat: { hitPoints: { current: -3, maximum: 30 } },
  },
};
it("stabilizes without healing, rejects dead or self targets, and applies one confirmed rest day", () => {
  const target = { kind: "patient" as const, characterId: "patient", revision: 1 };
  const first = applyClassicSkillEffect({ ...base, target, patient });
  expect(first).toMatchObject({
    patient: { details: { combat: { hitPoints: { stable: true, current: -3 } } } },
    effect: { kind: "first-aid", stable: true },
  });
  expect(applyClassicSkillEffect({ ...base, target, patient: first?.patient })).toBeNull();
  expect(
    applyClassicSkillEffect({ ...base, target: { ...target, characterId: "actor" }, patient }),
  ).toBeNull();
  expect(
    applyClassicSkillEffect({
      ...base,
      target,
      patient: {
        ...patient,
        details: { ...patient.details, combat: { hitPoints: { current: -10, maximum: 30 } } },
      },
    }),
  ).toBeNull();
  expect(
    applyClassicSkillEffect({ ...base, target, patient, check: { ...base.check, success: false } }),
  ).toEqual({ patient: undefined, effect: { kind: "first-aid", stable: false, hitPoints: -3 } });
  const care = {
    ...base,
    target: { ...target, rest: "full-day" as const, restDay: 1, suppliesConfirmed: true },
    patient: first?.patient,
    check: { ...base.check, task: "long-term-care" },
  };
  const rested = applyClassicSkillEffect(care);
  expect(rested).toMatchObject({
    patient: {
      details: {
        combat: { hitPoints: { current: 9, lastCareDay: 1 } },
        abilities: { damage: { str: 1, dex: 0 } },
      },
    },
    effect: { kind: "long-term-care", healed: 12 },
  });
  expect(applyClassicSkillEffect({ ...care, patient: rested?.patient })).toBeNull();
  expect(
    applyClassicSkillEffect({ ...care, target: { ...care.target, suppliesConfirmed: false } }),
  ).toBeNull();
  expect(
    applyClassicSkillEffect({ ...care, patient, check: { ...care.check, success: false } }),
  ).toBeNull();
});
it("handles the NPC attitude table and persists exact world record changes", () => {
  expect(classicNpcAttitude("hostile", 50)).toBe("helpful");
  expect(classicNpcAttitude("hostile", 19)).toBe("hostile");
  expect(classicNpcAttitude("unfriendly", 14)).toBe("unfriendly");
  expect(classicNpcAttitude("indifferent", 0)).toBe("unfriendly");
  expect(classicNpcAttitude("friendly", 0)).toBe("indifferent");
  expect(classicNpcAttitude("helpful", 0)).toBe("friendly");
  expect(classicNpcAttitude("friendly", 20.1)).toBeNull();
  const record = skillWorldRecordSchema.parse({
    kind: "npc",
    id: uid,
    title: "Fictional NPC",
    attitude: "hostile",
  });
  const target = { kind: "world" as const, recordId: uid, progressRevision: 1 };
  const progress = { quests: [], encounters: [], skillWorld: [record] };
  const check = { ...base.check, skillId: "diplomacy", task: "influence-attitude", total: 35 };
  expect(skillEffectDifficulty(target, record, check.skillId, check.task)).toBe(0);
  expect(applyClassicSkillEffect({ ...base, target, progress, record, check })).toMatchObject({
    progress: { skillWorld: [{ attitude: "friendly" }] },
    effect: { kind: "npc-attitude", previous: "hostile", attitude: "friendly" },
  });
  expect(applyClassicSkillEffect({ ...base, target, progress, record })).toBeNull();
});
it("opens and discovers fantasy obstacles and tracks craft progress with elapsed-time safeguards", () => {
  const target = { kind: "world" as const, recordId: uid, progressRevision: 1 };
  const trap = skillWorldRecordSchema.parse({
    kind: "obstacle",
    id: uid,
    title: "Dungeon fixture",
    obstacle: "trap",
    difficulty: 20,
    state: "hidden",
  });
  const make = (record: typeof trap, skillId: string, task: string, total: number) =>
    applyClassicSkillEffect({
      ...base,
      target,
      progress: { quests: [], encounters: [], skillWorld: [record] },
      record,
      check: { skillId, task, total, difficulty: 20, success: total >= 20, mode: "roll" },
    });
  expect(skillEffectDifficulty(target, trap, "search", "find-trap")).toBe(20);
  expect(make(trap, "search", "find-trap", 20)).toMatchObject({ effect: { state: "found" } });
  expect(make(trap, "search", "find-trap", 5)).toMatchObject({ effect: { state: "hidden" } });
  const found = skillWorldRecordSchema.parse({ ...trap, state: "found" });
  expect(make(found, "disable-device", "difficult", 15)).toMatchObject({
    effect: { state: "triggered" },
  });
  expect(make(found, "disable-device", "difficult", 16)).toMatchObject({
    effect: { state: "found" },
  });
  expect(make(found, "disable-device", "difficult", 21)).toMatchObject({
    effect: { state: "disabled" },
  });
  const lock = skillWorldRecordSchema.parse({ ...found, obstacle: "lock" });
  expect(make(lock, "open-lock", "simple-lock", 21)).toMatchObject({ effect: { state: "open" } });
  expect(make(lock, "disable-device", "difficult", 21)).toBeNull();
  const r = skillWorldRecordSchema.parse({
    kind: "craft",
    id: uid,
    title: "Craft fixture",
    characterId: "actor",
    skillId: "craft-woodworking",
    itemId: "fixture",
    itemRevision: 1,
    priceCopper: 5000,
    difficulty: 15,
    progressCopper: 0,
    materialsPaid: true,
    status: "active",
  });
  const craft = {
    ...base,
    target: { ...target, workPeriod: "week" as const, elapsedThroughDay: 7 },
    progress: { quests: [], encounters: [], skillWorld: [r] },
    record: r,
    check: {
      skillId: "craft-woodworking",
      task: "produce-item",
      total: 20,
      difficulty: 15,
      success: true,
      mode: "roll",
    },
  };
  expect(applyClassicSkillEffect(craft)).toMatchObject({
    effect: { progressCopper: 3000, status: "active" },
  });
  expect(
    applyClassicSkillEffect({ ...craft, target: { ...craft.target, elapsedThroughDay: 6 } }),
  ).toBeNull();
  expect(
    applyClassicSkillEffect({ ...craft, check: { ...craft.check, total: 9, success: false } }),
  ).toMatchObject({
    effect: { materialsRuined: true },
    progress: { skillWorld: [{ materialsPaid: false }] },
  });
  const journey = skillWorldRecordSchema.parse({
    kind: "journey",
    id: uid,
    title: "Fictional ravine",
    characterId: "actor",
    distanceFeet: 30,
    status: "active",
  });
  expect(
    applyClassicSkillEffect({
      ...base,
      target,
      progress: { quests: [], encounters: [], skillWorld: [journey] },
      record: journey,
      check: { ...base.check, skillId: "jump", task: "long-jump" },
    }),
  ).toMatchObject({ effect: { distanceFeet: 30, status: "completed" } });
});
