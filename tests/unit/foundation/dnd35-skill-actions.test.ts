import { expect, it } from "vitest";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import {
  classicSkillTasks,
  resolveClassicSkillAction,
} from "@/shared/rules-engine/dnd35-skill-actions";
const sheet = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 14, dex: 12, con: 10, int: 14, wis: 10, cha: 10 },
  skillRankHalves: [
    { skillId: "open-lock", halves: 10 },
    { skillId: "spellcraft", halves: 10 },
    { skillId: "bluff", halves: 10 },
    { skillId: "swim", halves: 10 },
    { skillId: "knowledge-arcana", halves: 10 },
  ],
  details: {
    skillRulesMode: "core-class",
    advancement: {
      classLevels: [
        { classId: "rogue", level: 8 },
        { classId: "wizard", level: 3 },
      ],
    },
    skills: { armorCheckPenalty: -2 },
  },
};
const base = {
  operationId: "00000000-0000-4000-8000-000000000001",
  expectedBranch: 0,
  characterId: "one",
  expectedRevision: 1,
  skillId: "climb",
  task: "adequate-holds",
  mode: "roll",
  context: {},
};
const run = (
  over: Record<string, unknown>,
  s: unknown = sheet,
  other: unknown = null,
  roller = () => 10,
) => resolveClassicSkillAction(s, { ...base, ...over }, other, roller);
it("maps standard task DCs across every rolled skill family and validates input", () => {
  expect(new Set(classicSkillTasks().map((t) => t.skill)).size).toBe(38);
  expect(classicSkillTasks().length).toBeGreaterThan(80);
  expect(run({})).toMatchObject({ difficulty: 15, modifier: 0, total: 10, success: false });
  expect(
    run({ skillId: "open-lock", task: "good-lock", context: { toolQuality: "masterwork" } }),
  ).toMatchObject({ difficulty: 30, modifier: 8 });
  expect(
    run({ skillId: "spellcraft", task: "identify-cast", context: { spellLevel: 3 } }),
  ).toMatchObject({ difficulty: 18, modifier: 9, success: true });
  expect(
    run({ skillId: "jump", task: "high-jump", context: { distanceFeet: 3, standingJump: true } }),
  ).toMatchObject({ difficulty: 24 });
  expect(
    run({ skillId: "knowledge-arcana", task: "identify-creature", context: { hitDice: 7 } }),
  ).toMatchObject({ difficulty: 17 });
  expect(run({ skillId: "swim", task: "rough" })).toMatchObject({ difficulty: 15, modifier: 3 });
  expect(run({ skillId: "disable-device", task: "simple" })).toBeNull();
  for (const change of [
    { task: "unknown" },
    { skillId: "unknown" },
    { skillId: "spellcraft", task: "identify-cast" },
    { skillId: "knowledge-arcana", task: "identify-creature", context: { hitDice: 0 } },
    { context: { toolQuality: "masterwork" } },
    { context: { specialtyMatched: true } },
    { mode: "take-10" },
    { mode: "take-20", safe: true, retrySafe: true, enoughTime: true },
    { opponent: { characterId: "two", revision: 1 } },
  ])
    expect(run(change)).toBeNull();
  expect(run({}, null)).toBeNull();
});
it("supports safe take 10/20 and prevents risk-free retries", () => {
  const dice = () => {
    throw Error("no roll");
  };
  expect(
    run(
      {
        skillId: "open-lock",
        task: "average-lock",
        mode: "take-20",
        safe: true,
        retrySafe: true,
        enoughTime: true,
      },
      sheet,
      null,
      dice,
    ),
  ).toMatchObject({ roll: 20, difficulty: 25, total: 26, success: true, timeMultiplier: 20 });
  expect(run({ mode: "take-10", safe: true }, sheet, null, dice)).toMatchObject({
    roll: 10,
    timeMultiplier: 1,
  });
  expect(run({ skillId: "swim", task: "stormy", mode: "take-10", safe: true })).toBeNull();
  expect(
    run({
      skillId: "open-lock",
      task: "average-lock",
      mode: "take-20",
      safe: true,
      retrySafe: false,
      enoughTime: true,
    }),
  ).toBeNull();
});
it("resolves an opposed roll only with exact two-character task data", () => {
  const cmd = { skillId: "bluff", task: "deceive", opponent: { characterId: "two", revision: 1 } };
  const dice = [10, 12];
  expect(run(cmd, sheet, sheet, () => dice.shift() ?? 1)).toMatchObject({
    success: true,
    total: 15,
    opposed: { skillId: "sense-motive", roll: 12, total: 12 },
  });
  expect(run({ ...cmd, mode: "take-10", safe: true }, sheet, sheet)).toBeNull();
  expect(run({ ...cmd, opponent: { characterId: "one", revision: 1 } }, sheet, sheet)).toBeNull();
  expect(run(cmd)).toBeNull();
  expect(run({ skillId: "bluff", task: "deceive" })).toBeNull();
});

it("blocks psionic insight (but not magical insight) against Chaotic Mind in opposed skills", () => {
  const cmd = { skillId: "bluff", task: "deceive", opponent: { characterId: "two", revision: 1 } };
  const enc = "00000000-0000-4000-8000-000000000001";
  const insight = (sourceId: string) => ({
    ...sheet,
    details: {
      ...sheet.details,
      conditions: [
        {
          conditionId: "insight",
          sourceId,
          spellEncounterId: enc,
          spellExpiresRound: 5,
          spellModifier: { statistic: "skill.bluff", type: "insight", amount: 5 },
        },
      ],
    },
  });
  const chaotic = {
    ...sheet,
    abilityScores: { ...sheet.abilityScores, cha: 16 },
    details: {
      ...sheet.details,
      identity: { alignment: "cg" },
      feats: [{ featId: "chaotic-mind" }],
    },
  };
  expect(run(cmd, insight("srd35-power-precognition"), sheet)?.modifier).toBe(10);
  expect(run(cmd, insight("srd35-power-precognition"), chaotic)?.modifier).toBe(5);
  expect(run(cmd, insight("srd35-spell-foresight"), chaotic)?.modifier).toBe(10);
});
it("resolves psionic tasks, synergy, and focus without trusting a client die", () => {
  const psion = {
    ...sheet,
    skillRankHalves: [
      "autohypnosis",
      "concentration",
      "knowledge-psionics",
      "psicraft",
      "use-psionic-device",
    ].map((skillId) => ({ skillId, halves: 10 })),
    details: {
      ...sheet.details,
      advancement: { classLevels: [{ classId: "psion", level: 10 }] },
      psionics: { currentPowerPoints: 3, maximumPowerPoints: 3, disciplines: ["metacreativity"] },
      feats: [{ featId: "psionic-affinity" }, { featId: "combat-manifestation" }],
    },
  };
  expect(run({ skillId: "autohypnosis", task: "resist-dying" }, psion)).toMatchObject({
    difficulty: 20,
    modifier: 7,
  });
  expect(run({ skillId: "knowledge-psionics", task: "basic" }, psion)).toMatchObject({
    modifier: 9,
  });
  expect(
    run(
      {
        skillId: "psicraft",
        task: "address-power-stone",
        context: { powerLevel: 3, psionicDiscipline: "metacreativity" },
      },
      psion,
    ),
  ).toMatchObject({ difficulty: 18, modifier: 15 });
  expect(
    run(
      { skillId: "use-psionic-device", task: "use-power-stone", context: { manifesterLevel: 5 } },
      psion,
    ),
  ).toMatchObject({ difficulty: 25, modifier: 9 });
  expect(
    run({ skillId: "use-psionic-device", task: "use-dorje", mode: "take-10", safe: true }, psion),
  ).toBeNull();
  expect(run({ skillId: "psicraft", task: "identify-manifestation" }, psion)).toBeNull();
  expect(
    run({ skillId: "psicraft", task: "unusual-effect", context: { difficulty: 29 } }, psion),
  ).toBeNull();
  expect(
    run(
      { skillId: "concentration", task: "manifest-defensively", context: { powerLevel: 3 } },
      psion,
    ),
  ).toMatchObject({ difficulty: 18, modifier: 9 });
  expect(
    run(
      { skillId: "concentration", task: "manifest-injury", context: { damage: 7, powerLevel: 3 } },
      psion,
    ),
  ).toMatchObject({ difficulty: 20 });
  expect(
    run(
      {
        skillId: "concentration",
        task: "manifest-continuous-damage",
        context: { damage: 7, powerLevel: 3 },
      },
      psion,
    ),
  ).toMatchObject({ difficulty: 16 });
  expect(
    run({ skillId: "concentration", task: "gain-psionic-focus" }, psion, null, () => 20),
  ).toMatchObject({ success: true, difficulty: 20 });
  expect(run({ skillId: "concentration", task: "gain-psionic-focus" }, sheet)).toBeNull();
  const focused = {
    ...psion,
    details: { ...psion.details, psionics: { ...psion.details.psionics, psionicFocus: true } },
  };
  expect(run({ skillId: "concentration", task: "gain-psionic-focus" }, focused)).toBeNull();
  expect(
    run(
      {
        skillId: "concentration",
        task: "manifest-defensively",
        context: { powerLevel: 3 },
        usePsionicFocus: true,
      },
      focused,
      null,
      () => {
        throw Error("no die");
      },
    ),
  ).toMatchObject({ roll: 15, total: 24, success: true });
  expect(
    run(
      {
        skillId: "concentration",
        task: "manifest-defensively",
        context: { powerLevel: 3 },
        usePsionicFocus: true,
      },
      psion,
    ),
  ).toBeNull();
  expect(
    run({ skillId: "psicraft", task: "identify-tattoo", usePsionicFocus: true }, focused),
  ).toBeNull();
  expect(run({ skillId: "autohypnosis", task: "memorize" }, sheet)).toBeNull();
});
