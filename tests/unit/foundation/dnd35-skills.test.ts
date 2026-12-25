import { expect, it } from "vitest";
import {
  CampaignSystem,
  characterSheetSchema,
  newBuiltInSheet,
} from "@/shared/schemas/campaign-persistence";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { campaignCheckEngine } from "@/shared/rules-engine/action-engine";
import {
  classicSkill,
  classicSkillCap,
  classicSkillPointBudget,
  isClassicClassSkill,
  grantClassicSkillPoints,
  allocateClassicSkillPoints,
  resolveClassicSkillAttempt,
  resolveClassicOpposedSkill,
} from "@/shared/rules-engine/dnd35-skills";
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const base = () =>
  characterSheetSchema.parse({
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    abilityScores: { str: 14, dex: 12, con: 10, int: 14, wis: 10, cha: 10 },
    details: {
      identity: { raceId: "human" },
      advancement: { classLevels: [{ classId: "rogue", level: 1 }] },
      skills: { armorCheckPenalty: -2 },
    },
  });
const classic = () => {
  const s = base();
  if (s.system !== CampaignSystem.Dnd35) throw Error("fixture");
  return s;
};
it("catalogs all core skills, specialties, class lists and exact half-rank caps", () => {
  const s = classic();
  expect(classicSkill("srd35-skill-swim")).toMatchObject({ ability: "str", armor: 2 });
  expect(classicSkill("craft-alchemy")).toMatchObject({ ability: "int", trained: false });
  expect(classicSkill("constructor")).toBeNull();
  expect(classicSkill("unknown")).toBeNull();
  expect(isClassicClassSkill(s, "rogue", "climb")).toBe(true);
  expect(isClassicClassSkill(s, "rogue", "knowledge-arcana")).toBe(false);
  expect(isClassicClassSkill(s, "wizard", "knowledge-arcana")).toBe(true);
  expect(isClassicClassSkill(s, "wizard", "craft-alchemy")).toBe(true);
  expect(isClassicClassSkill(s, "constructor", "climb")).toBe(false);
  expect(classicSkillCap(s, "climb")).toBe(8);
  expect(classicSkillCap(s, "spellcraft")).toBe(4);
  expect(
    classicSkillCap(
      {
        ...s,
        details: {
          ...s.details,
          advancement: {
            classLevels: [
              { classId: "rogue", level: 1 },
              { classId: "wizard", level: 2 },
            ],
          },
        },
      },
      "spellcraft",
    ),
  ).toBe(12);
  const cleric = {
    ...s,
    details: {
      ...s.details,
      spellcasting: [
        {
          sourceId: "cleric",
          tradition: "divine" as const,
          domains: ["trickery", "travel", "plant"],
        },
      ],
    },
  };
  for (const id of ["bluff", "hide", "disguise", "survival", "knowledge-nature"])
    expect(isClassicClassSkill(cleric, "cleric", id)).toBe(true);
  expect(classicSkillPointBudget("rogue", 2, true, true)).toBe(44);
  expect(classicSkillPointBudget("fighter", -5, false, false)).toBe(1);
  expect(classicSkillPointBudget("unknown", 0, false, false)).toBeNull();
  expect(classicSkillPointBudget("rogue", 1.5, false, false)).toBeNull();
});
it("grants a single DM-confirmed first-level skill budget and spends class/cross-class points", () => {
  const s = classic(),
    grant = grantClassicSkillPoints(s, { classId: "rogue" });
  expect(grant).toMatchObject({
    details: {
      skillRulesMode: "core-class",
      advancement: {
        unspentSkillPoints: 44,
        skillAllocationLevel: 1,
        skillAllocationClassId: "rogue",
      },
    },
  });
  expect(grantClassicSkillPoints(grant, { classId: "rogue" })).toBeNull();
  expect(grantClassicSkillPoints(s, { classId: "wizard" })).toBeNull();
  expect(
    grantClassicSkillPoints(
      { ...s, skillRankHalves: [{ skillId: "climb", halves: 2 }] },
      { classId: "rogue" },
    ),
  ).toBeNull();
  const bought = allocateClassicSkillPoints(grant, {
    classId: "rogue",
    purchases: [
      { skillId: "climb", points: 4 },
      { skillId: "spellcraft", points: 3 },
    ],
  });
  expect(bought).toMatchObject({
    skillRankHalves: [
      { skillId: "climb", halves: 8 },
      { skillId: "spellcraft", halves: 3 },
    ],
    details: { advancement: { unspentSkillPoints: 37 } },
  });
  for (const p of [
    { skillId: "climb", points: 1 },
    { skillId: "spellcraft", points: 2 },
    { skillId: "knowledge", points: 1 },
    { skillId: "profession", points: 1 },
    { skillId: "speak-language", points: 1 },
    { skillId: "bogus", points: 1 },
  ])
    expect(allocateClassicSkillPoints(bought, { classId: "rogue", purchases: [p] })).toBeNull();
  expect(
    allocateClassicSkillPoints(grant, {
      classId: "wizard",
      purchases: [{ skillId: "climb", points: 1 }],
    }),
  ).toBeNull();
  expect(
    allocateClassicSkillPoints(grant, {
      classId: "rogue",
      purchases: [
        { skillId: "climb", points: 1 },
        { skillId: "srd35-skill-climb", points: 1 },
      ],
    }),
  ).toBeNull();
  expect(
    allocateClassicSkillPoints(grant, {
      classId: "rogue",
      purchases: [{ skillId: "climb", points: 45 }],
    }),
  ).toBeNull();
});
it("computes untrained checks, armor penalties and synergy without trusting recorded ability", () => {
  const s = classic();
  const sheet = {
    ...s,
    skillRankHalves: [
      { skillId: "bluff", halves: 10 },
      { skillId: "sense-motive", halves: 10 },
      { skillId: "diplomacy", halves: 5 },
      { skillId: "tumble", halves: 10 },
      { skillId: "spellcraft", halves: 1 },
    ],
    details: {
      ...s.details,
      skillRulesMode: "core-class",
      advancement: { classLevels: [{ classId: "rogue", level: 3 }] },
      skills: {
        armorCheckPenalty: -2,
        modifiers: [{ skillId: "diplomacy", ability: "str", miscellaneous: 1 }],
      },
    },
  };
  const v = campaignRulesEngine.evaluate(pin, sheet);
  if (!v) throw Error("stats");
  const values = Object.fromEntries(v.statistics.map((x) => [x.key, x.value]));
  expect(values).toMatchObject({
    "skill.diplomacy": 7,
    "skill.swim": -2,
    "skill.balance": 1,
    "skill.climb": 0,
    "skill.knowledge-arcana": 2,
  });
  expect(values).not.toHaveProperty("skill.spellcraft");
  expect(values).not.toHaveProperty("skill.speak-language");
  expect(campaignCheckEngine.resolve(v, "skill.knowledge-arcana", 11, 20)).toBeNull();
  expect(campaignCheckEngine.resolve(v, "skill.knowledge-arcana", 10, 8)).toMatchObject({
    outcome: "success",
  });
  expect(campaignCheckEngine.resolve(v, "skill.diplomacy", 8, 1)).toMatchObject({
    outcome: "success",
  });
});
it("adjudicates taking 10/20 and opposed skill ties with server rolls", () => {
  const b = {
    modifier: 4,
    difficulty: 15,
    mode: "take-10" as const,
    safe: true,
    retrySafe: true,
    enoughTime: true,
    skillId: "climb",
  };
  expect(
    resolveClassicSkillAttempt(b, () => {
      throw Error("no dice");
    }),
  ).toMatchObject({ roll: 10, success: false });
  expect(resolveClassicSkillAttempt({ ...b, mode: "take-20" }, () => 1)).toMatchObject({
    total: 24,
    success: true,
    timeMultiplier: 20,
  });
  for (const x of [
    { safe: false },
    { mode: "take-20" as const, retrySafe: false },
    { mode: "take-20" as const, enoughTime: false },
    { skillId: "use-magic-device" },
    { skillId: "unknown" },
    { modifier: 1.5 },
  ])
    expect(resolveClassicSkillAttempt({ ...b, ...x }, () => 1)).toBeNull();
  expect(resolveClassicSkillAttempt({ ...b, mode: "roll" }, () => 20)).toMatchObject({
    roll: 20,
    success: true,
  });
  expect(resolveClassicSkillAttempt({ ...b, mode: "roll" }, () => 0)).toBeNull();
  let dice = [10, 11];
  expect(resolveClassicOpposedSkill(3, 2, () => dice.shift() ?? 1)).toMatchObject({
    winner: "left",
  });
  dice = [5, 5, 6, 7];
  expect(resolveClassicOpposedSkill(2, 2, () => dice.shift() ?? 1)).toMatchObject({
    winner: "right",
  });
  expect(resolveClassicOpposedSkill(2, 2, () => 1)).toBeNull();
  expect(resolveClassicOpposedSkill(2, 2, () => 0)).toBeNull();
});
it("purchases language knowledge rather than rolling or storing a skill rank", async () => {
  const { purchaseClassicLanguages } = await import("@/shared/rules-engine/dnd35-skills");
  const s = classic(),
    rogue = grantClassicSkillPoints(s, { classId: "rogue" });
  const result = purchaseClassicLanguages(rogue, {
    classId: "rogue",
    languages: ["elven", "draconic"],
  });
  expect(result).toMatchObject({
    skillRankHalves: [],
    details: {
      identity: { languages: ["elven", "draconic"] },
      advancement: { unspentSkillPoints: 40 },
    },
  });
  expect(purchaseClassicLanguages(result, { classId: "rogue", languages: ["elven"] })).toBeNull();
  expect(purchaseClassicLanguages(rogue, { classId: "rogue", languages: ["druidic"] })).toBeNull();
  expect(
    purchaseClassicLanguages(rogue, { classId: "rogue", languages: ["elven", "elven"] }),
  ).toBeNull();
  expect(purchaseClassicLanguages(rogue, { classId: "bard", languages: ["elven"] })).toBeNull();
  const bard = {
    ...s,
    details: { ...s.details, advancement: { classLevels: [{ classId: "bard", level: 1 }] } },
  };
  const bank = grantClassicSkillPoints(bard, { classId: "bard" });
  expect(purchaseClassicLanguages(bank, { classId: "bard", languages: ["elven"] })).toMatchObject({
    details: { advancement: { unspentSkillPoints: 35 } },
  });
  expect(purchaseClassicLanguages(null, { classId: "rogue", languages: ["elven"] })).toBeNull();
});

it("allocates psionic base-class skills and discipline-specific access", () => {
  const s = classic();
  const psion = {
    ...s,
    details: {
      ...s.details,
      advancement: { classLevels: [{ classId: "psion", level: 1 }] },
      psionics: { disciplines: ["psychokinesis"] },
    },
  };
  expect(classicSkillPointBudget("psion", 2, true, true)).toBe(20);
  expect(isClassicClassSkill(psion, "psion", "autohypnosis")).toBe(true);
  expect(isClassicClassSkill(psion, "psion", "use-psionic-device")).toBe(false);
  expect(isClassicClassSkill(psion, "psychic-warrior", "autohypnosis")).toBe(true);
  expect(isClassicClassSkill(psion, "soulknife", "psicraft")).toBe(false);
  expect(isClassicClassSkill(psion, "wilder", "psicraft")).toBe(true);
  expect(classicSkillCap(psion, "autohypnosis")).toBe(8);
  expect(classicSkillCap(psion, "use-psionic-device")).toBe(4);
  expect(
    allocateClassicSkillPoints(grantClassicSkillPoints(psion, { classId: "psion" }), {
      classId: "psion",
      purchases: [
        { skillId: "autohypnosis", points: 4 },
        { skillId: "use-psionic-device", points: 4 },
      ],
    }),
  ).toMatchObject({
    skillRankHalves: [
      { skillId: "autohypnosis", halves: 8 },
      { skillId: "use-psionic-device", halves: 4 },
    ],
  });
});
