import { expect, it } from "vitest";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
import {
  soulknifeProfile,
  verifiedSoulknife,
  soulknifeAttackProfile,
  updateSoulknife,
  mindBladePropertyCost,
  soulknifeCatalog,
  bladewindSchema,
} from "@/shared/rules-engine/dnd35-soulknife";
import { classicMinimumExperience } from "@/shared/rules-engine/dnd35-progression";
import { campaignCombatEngine } from "@/shared/rules-engine/combat-engine";
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 16, dex: 14, con: 14, int: 12, wis: 14, cha: 10 },
  details: { identity: { raceId: "human", size: "medium", creatureTypeId: "humanoid" } },
};
const cmd = {
  operationId: "00000000-0000-4000-8000-000000000001",
  expectedBranch: 0,
  characterId: "one",
  expectedRevision: 1,
};
const enc = "00000000-0000-4000-8000-000000000002";
const clock = {
  status: "active",
  encounterId: enc,
  version: 2,
  round: 1,
  order: [{ characterId: "one" }],
  turn: 0,
};
const run = (
  s: unknown,
  action: string,
  extra: Record<string, unknown> = {},
  inCombat = false,
  n = 20,
) =>
  updateSoulknife(
    s,
    { ...cmd, action, ...extra, ...(inCombat ? { encounterId: enc, encounterVersion: 2 } : {}) },
    inCombat ? clock : undefined,
    () => n,
  );
const level = (n: number) => {
  let s: unknown = base;
  for (let i = 1; i <= n; i++) {
    s = run({ ...(s as object), experience: classicMinimumExperience(i) }, "advance");
    if (!s) throw Error("advance " + i);
  }
  return s as Extract<
    NonNullable<ReturnType<typeof updateSoulknife>>,
    { system: CampaignSystem.Dnd35 }
  >;
};
const asSheet = (s: ReturnType<typeof updateSoulknife>) => {
  if (!s || s.system !== CampaignSystem.Dnd35) throw Error("fixture");
  return s;
};
it("advances all twenty levels and uses server-owned mind blade profiles", () => {
  expect(soulknifeCatalog).toHaveLength(13);
  expect(soulknifeProfile(20)).toMatchObject({
    baseAttack: 15,
    fortitude: 6,
    reflex: 12,
    will: 12,
    enhancement: 5,
    propertyBudget: 4,
    strikeDice: 5,
    multipleThrow: true,
  });
  expect(soulknifeProfile(0)).toBeNull();
  const s = level(20);
  expect(verifiedSoulknife(s)?.level).toBe(20);
  expect(s.details?.psionics).toMatchObject({ maximumPowerPoints: 2, currentPowerPoints: 2 });
  expect(s.details?.feats).toEqual(
    expect.arrayContaining([
      { featId: "wild-talent", sourceId: "soulknife" },
      { featId: "weapon-focus", choice: "mind-blade", sourceId: "soulknife" },
      { featId: "greater-weapon-focus", choice: "mind-blade", sourceId: "soulknife" },
    ]),
  );
  expect(soulknifeAttackProfile(s, "mind-blade")).toBeNull();
  const blade = asSheet(run(s, "draw"));
  expect(soulknifeAttackProfile(blade, "mind-blade")).toMatchObject({
    attackBonuses: [25, 20, 15],
    damage: "1d6+8",
    enhancement: 5,
  });
  const sword = asSheet(run(blade, "shape", { shape: "bastard-sword" }));
  expect(soulknifeAttackProfile(sword, "mind-blade")).toMatchObject({
    damage: "1d10+9",
    wielding: "two-handed",
  });
  const split = asSheet(run(sword, "shape", { shape: "split" }));
  expect(soulknifeAttackProfile(split, "mind-blade-offhand")).toMatchObject({
    enhancement: 4,
    damage: "1d6+5",
  });
  expect(run(s, "advance")).toBeNull();
  expect(run(asSheet(run(level(4), "draw")), "shape", { shape: "split" })).toBeNull();
});
it("validates enhancement budgets, charge, null fields and combat action restrictions", () => {
  const s = level(13),
    blade = asSheet(run(s, "draw"));
  expect(mindBladePropertyCost(["keen", "collision"])).toBe(3);
  expect(mindBladePropertyCost(["keen", "keen"])).toBeNull();
  expect(
    run(blade, "enhance", {
      properties: ["collision", "keen"],
      confirmed: true,
      concentrationHours: 8,
    }),
  ).toBeNull();
  const enh = asSheet(
    run(blade, "enhance", {
      properties: ["keen", "psychokinetic"],
      confirmed: true,
      concentrationHours: 8,
    }),
  );
  expect(soulknifeAttackProfile(enh, "mind-blade")?.criticalThreatMinimum).toBe(17);
  expect(
    run(enh, "enhance", { properties: [], concentrationHours: 7, confirmed: true }),
  ).toBeNull();
  expect(run(enh, "charge", { abilityDamage: 4, ability: "int" })).toBeNull();
  const charged = asSheet(run(enh, "charge", { abilityDamage: 1, ability: "int" }, true));
  expect(charged.details?.soulknife?.charge).toEqual({ dice: 2, ability: "int", abilityDamage: 1 });
  expect(run(charged, "charge", {}, true)).toBeNull();
  expect(run(charged, "shape", { shape: "split" }, true)).toBeNull();
  const gone = asSheet(run(charged, "dismiss"));
  expect(gone.details?.soulknife?.charge).toBeDefined();
  const failed = asSheet(run(blade, "null-field", { confirmed: true }, true, 1));
  expect(failed.details?.soulknife).toMatchObject({
    manifested: false,
    nullField: { success: false },
  });
  const success = asSheet(run(blade, "null-field", { confirmed: true }, true, 20));
  expect(success.details?.soulknife?.nullField).toMatchObject({ success: true, expiresRound: 14 });
  expect(run(success, "draw", {}, true)).toBeNull();
  expect(
    bladewindSchema.safeParse({
      ...cmd,
      encounterId: enc,
      encounterVersion: 2,
      confirmed: true,
      targets: [{ characterId: "two", revision: 1, distanceFeet: 10 }],
    }).success,
  ).toBe(false);
});
it("spends psychic strike once on eligible hit, preserves it on misses and handles multiple throws", () => {
  const blade = asSheet(run(level(17), "draw"));
  const charged = asSheet(run(blade, "charge", { abilityDamage: 2, ability: "wis" }));
  const target = {
    ...base,
    details: {
      ...base.details,
      combat: { armorClass: {}, hitPoints: { maximum: 100, current: 100 } },
    },
  };
  const args = { attacker: charged, target, attackId: "mind-blade", attackIndex: 0 };
  const miss = campaignCombatEngine.attack(pin, args, () => 1);
  expect(miss).toMatchObject({ hit: false, damage: 0 });
  expect(miss?.attackerSheet).toBeUndefined();
  const hit = campaignCombatEngine.attack(pin, args, (sides) => (sides === 20 ? 15 : sides));
  expect(hit).toMatchObject({
    hit: true,
    psychicStrike: { dice: 2, damage: 16, abilityDamage: 2 },
    targetSheet: { details: { abilities: { damage: { wis: 2 } } } },
  });
  expect(
    hit?.attackerSheet?.system === "dnd-3.5" && hit.attackerSheet.details?.soulknife?.charge,
  ).toBeUndefined();
  const undead = {
    ...target,
    details: { ...target.details, identity: { creatureTypeId: "undead" } },
  };
  expect(
    campaignCombatEngine.attack(pin, { ...args, target: undead }, (sides) =>
      sides === 20 ? 15 : sides,
    )?.psychicStrike,
  ).toBeUndefined();
  const full = campaignCombatEngine.attack(
    pin,
    { ...args, attackId: "mind-blade-throw", distanceFeet: 30, fullAttack: true },
    (sides) => (sides === 20 ? 15 : sides),
  );
  expect(full?.fullAttack?.length).toBe(3);
  expect(full?.fullAttack?.filter((x) => x.psychicStrike).length).toBe(1);
  expect(
    full?.attackerSheet?.system === "dnd-3.5" && full.attackerSheet.details?.soulknife?.manifested,
  ).toBe(false);
});
