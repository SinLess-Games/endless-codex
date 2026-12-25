import { expect, it } from "vitest";
import {
  CampaignSystem,
  characterSheetSchema,
  newBuiltInSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  classicConditionIds,
  classicConditionState,
  updateClassicCondition,
  classicDyingTick,
  reviewedClassicCondition,
} from "@/shared/rules-engine/dnd35-conditions";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { campaignCheckEngine } from "@/shared/rules-engine/action-engine";
import { expireEncounterSpellEffects } from "@/shared/rules-engine/spell-expiration";
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const root = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 16, dex: 14, con: 12, int: 10, wis: 10, cha: 10 },
  details: {
    skillRulesMode: "core-class",
    combat: {
      hitPoints: { current: 12, maximum: 20 },
      armorClass: { armor: 3, dodge: 1 },
      savingThrows: { fortitude: { base: 2 }, reflex: { base: 2 }, will: { base: 1 } },
      initiative: {},
      speed: { land: 30 },
      baseAttackBonus: 3,
    },
  },
};
const sheet = (conditions: string[] = [], hp = { current: 12, maximum: 20 }) => {
  const r = characterSheetSchema.parse({
    ...root,
    details: {
      ...root.details,
      combat: { ...root.details.combat, hitPoints: hp },
      conditions: conditions.map((conditionId) => ({ conditionId })),
    },
  });
  if (r.system !== CampaignSystem.Dnd35) throw Error("fixture");
  return r;
};
const op = "00000000-0000-4000-8000-000000000001";
const cmd = {
  operationId: op,
  expectedBranch: 0,
  characterId: "hero",
  expectedRevision: 1,
  conditionId: "dazed",
  action: "apply",
  sourceId: "fixture",
};
it("maps all 38 SRD conditions and handles stacking, movement, ability and action restrictions", () => {
  expect(classicConditionIds).toHaveLength(38);
  for (const condition of classicConditionIds)
    expect(reviewedClassicCondition(condition)).toBe(true);
  expect(reviewedClassicCondition("unknown")).toBe(false);
  const s = classicConditionState(
    sheet(["shaken", "frightened", "sickened", "fatigued", "exhausted", "entangled", "dazzled"]),
  );
  expect(s.penalty).toBe(4);
  expect(s.effectiveAbility("str", 16)).toBe(10);
  expect(s.effectiveAbility("dex", 14)).toBe(4);
  expect(s.attackPenalty).toBe(-7);
  expect(s.damagePenalty).toBe(-2);
  expect(s.speedPercent).toBe(50);
  expect(s.canAttack).toBe(false);
  for (const condition of [
    "dazed",
    "nauseated",
    "stunned",
    "cowering",
    "panicked",
    "confused",
    "fascinated",
    "paralyzed",
    "unconscious",
    "grappling",
    "pinned",
    "turned",
    "incorporeal",
  ])
    expect(classicConditionState(sheet([condition])).canAttack).toBe(false);
  expect(classicConditionState(sheet(["unknown"])).canCast).toBe(false);
  expect(classicConditionState(sheet(["deafened"])).canCheck("listen")).toBe(false);
  expect(classicConditionState(sheet(["blinded"])).canCheck("spot")).toBe(false);
  expect(classicConditionState(sheet(["blinded"])).concealment).toBe(50);
  expect(classicConditionState(sheet(["invisible"])).targetConcealment).toBe(50);
  expect(classicConditionState(sheet(["checked"])).speedPercent).toBe(0);
});
it("derives HP and zero-ability statuses and rolls dying stabilization", () => {
  expect(classicConditionState(sheet([], { current: -10, maximum: 20 })).has("dead")).toBe(true);
  expect(
    classicConditionState(sheet([], { current: -3, maximum: 20 })).has("dying", "unconscious"),
  ).toBe(true);
  expect(classicConditionState(sheet([], { current: 0, maximum: 20 })).has("disabled")).toBe(true);
  const dying = sheet([], { current: -3, maximum: 20 });
  expect(classicDyingTick(dying, () => 10)).toMatchObject({
    details: { combat: { hitPoints: { stable: true, current: -3 } } },
  });
  expect(classicDyingTick(dying, () => 11)).toMatchObject({
    details: { combat: { hitPoints: { stable: false, current: -4 } } },
  });
  expect(classicDyingTick(dying, () => 101)).toBeNull();
  expect(classicDyingTick(sheet(), () => 10)).toBeNull();
  expect(classicDyingTick(sheet([], { current: -10, maximum: 20 }), () => 10)).toBeNull();
  const s = {
    ...dying,
    details: {
      ...dying.details,
      combat: { ...dying.details?.combat, hitPoints: { current: -3, maximum: 20, stable: true } },
    },
  };
  expect(classicConditionState(s).has("stable")).toBe(true);
  expect(classicDyingTick(s, () => 10)).toBeNull();
  const fallen = { ...sheet(), abilityScores: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 } };
  expect(classicConditionState(fallen).has("dead", "paralyzed", "helpless", "unconscious")).toBe(
    true,
  );
});
it("computes penalties in rules evaluation and denies blocked checks without changing ability modifier", () => {
  const s = sheet(["shaken", "blinded", "deafened", "fatigued"]);
  const stats = campaignRulesEngine.evaluate(pin, s);
  if (!stats) throw Error("stats");
  const v = Object.fromEntries(stats.statistics.map((x) => [x.key, x.value]));
  expect(v).toMatchObject({
    "ability.str.modifier": 2,
    "ability.dex.modifier": 1,
    "armorClass.normal": 11,
    "save.fortitude": 1,
    initiative: -3,
    "movement.land": 15,
    "skill.climb": -4,
  });
  expect(campaignCheckEngine.resolve(stats, "skill.spot", 10, 20)).toBeNull();
  expect(campaignCheckEngine.resolve(stats, "skill.listen", 10, 20)).toBeNull();
  expect(campaignCheckEngine.resolve(stats, "ability.str.modifier", 10, 10)).toMatchObject({
    modifier: 0,
    total: 10,
    outcome: "success",
  });
  const dazed = campaignRulesEngine.evaluate(pin, sheet(["dazed"]));
  if (!dazed) throw Error("dazed");
  expect(campaignCheckEngine.resolve(dazed, "skill.climb", 0, 20)).toBeNull();
});
it("applies timed and permanent conditions, exact expiry, rest recovery, and refuses derived tags", () => {
  const s = sheet(),
    clock = { encounterId: op, version: 1, round: 2, status: "active" };
  const timed = updateClassicCondition(
    s,
    { ...cmd, rounds: 2, encounterId: op, encounterVersion: 1 },
    clock,
  );
  expect(timed).toMatchObject({
    details: {
      conditions: [{ conditionId: "dazed", managedCondition: true, spellExpiresRound: 4 }],
    },
  });
  expect(expireEncounterSpellEffects(timed, op, 4, false)).toMatchObject({
    details: { conditions: [] },
  });
  expect(updateClassicCondition(s, { ...cmd, rounds: 2 })).toBeNull();
  expect(
    updateClassicCondition(s, { ...cmd, rounds: 2, encounterId: op, encounterVersion: 2 }, clock),
  ).toBeNull();
  expect(updateClassicCondition(s, { ...cmd, conditionId: "dead" })).toBeNull();
  expect(updateClassicCondition(s, { ...cmd, action: "remove" })).toBeNull();
  expect(updateClassicCondition(timed, { ...cmd, action: "remove" })).toMatchObject({
    details: { conditions: [] },
  });
  const fatigue = updateClassicCondition(s, { ...cmd, conditionId: "fatigued" });
  const exhausted = updateClassicCondition(fatigue, { ...cmd, conditionId: "fatigued" });
  expect(exhausted).toMatchObject({ details: { conditions: [{ conditionId: "exhausted" }] } });
  const recovered = updateClassicCondition(exhausted, {
    ...cmd,
    conditionId: "exhausted",
    action: "rest-recover",
    restHours: 1,
  });
  expect(recovered).toMatchObject({ details: { conditions: [{ conditionId: "fatigued" }] } });
  expect(
    updateClassicCondition(recovered, {
      ...cmd,
      conditionId: "fatigued",
      action: "rest-recover",
      restHours: 7,
    }),
  ).toBeNull();
  expect(
    updateClassicCondition(recovered, {
      ...cmd,
      conditionId: "fatigued",
      action: "rest-recover",
      restHours: 8,
    }),
  ).toMatchObject({ details: { conditions: [] } });
});
