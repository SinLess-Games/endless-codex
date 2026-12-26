import { expect, it } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  wilderProfile,
  wilderCatalog,
  updateWilder,
  verifiedWilder,
  wilderVolatileCost,
  payVolatileMind,
  wilderPowerLevel,
  wilderEnervated,
  wilderEuphoria,
} from "@/shared/rules-engine/dnd35-wilder";
import { classicMinimumExperience } from "@/shared/rules-engine/dnd35-progression";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { classicConditionState } from "@/shared/rules-engine/dnd35-conditions";
import { expireEncounterSpellEffects } from "@/shared/rules-engine/spell-expiration";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 12, dex: 14, con: 14, int: 12, wis: 10, cha: 18 },
  details: { identity: { raceId: "human" } },
} as Classic;
const cmd = {
  operationId: crypto.randomUUID(),
  expectedBranch: 0,
  characterId: "wilder-hero",
  expectedRevision: 1,
  action: "advance",
};
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const make = (level: number) => {
  let s = base;
  for (let n = 1; n <= level; n++) {
    const next = updateWilder({ ...s, experience: classicMinimumExperience(n)! }, cmd);
    expect(next).not.toBeNull();
    s = next as Classic;
  }
  return s;
};
const clock = {
  status: "active",
  encounterId: crypto.randomUUID(),
  version: 10,
  round: 3,
  turn: 0,
  order: [{ characterId: cmd.characterId }, { characterId: "enemy" }],
};
const mark = { encounterId: clock.encounterId, encounterVersion: clock.version };
it("validates the exact 20-level class and reserve progression", () => {
  const pp = [
    2, 6, 11, 17, 25, 35, 46, 58, 72, 88, 106, 126, 147, 170, 195, 221, 250, 280, 311, 343,
  ];
  for (let n = 1; n <= 20; n++)
    expect(wilderProfile(n, 18)).toMatchObject({
      basePoints: pp[n - 1],
      bonusPoints: n * 2,
      powersKnown: 1 + Math.floor(n / 2),
    });
  expect(wilderProfile(20, 18)).toMatchObject({
    maximumPoints: 383,
    wildSurge: 6,
    volatileMind: 4,
    euphoria: 3,
    baseAttack: 15,
    fortitude: 6,
    reflex: 6,
    will: 12,
    maximumPowerLevel: 9,
  });
  expect(wilderProfile(0, 18)).toBeNull();
  expect(wilderProfile(21, 18)).toBeNull();
  expect(wilderProfile(1, -1)).toBeNull();
  expect(wilderCatalog).toHaveLength(6);
  const s = make(20);
  expect(s.details?.psionics).toMatchObject({
    ability: "cha",
    manifesterLevel: 20,
    maximumPowerPoints: 383,
  });
  expect(verifiedWilder(s)?.level).toBe(20);
  expect(updateWilder(s, cmd)).toBeNull();
  expect(updateWilder(base, { ...cmd, action: "recover" })).toBeNull();
  expect(updateWilder({ ...base, experience: 1000 }, cmd)).toBeNull();
});
it("learns only eligible known powers and recovers once per confirmed day", () => {
  let s = make(6);
  const learn = {
    ...cmd,
    action: "learn",
    powerIds: ["srd35-power-body-adjustment", "srd35-power-body-purification"],
  };
  expect(wilderPowerLevel("srd35-power-body-adjustment")).toBe(3);
  expect(wilderPowerLevel("srd35-power-anchored-navigation")).toBeNull();
  expect(wilderPowerLevel("srd35-power-anchored-navigation", true)).toBe(4);
  expect(wilderPowerLevel("missing")).toBeNull();
  expect(updateWilder(s, { ...learn, powerIds: ["missing"] })).toBeNull();
  expect(updateWilder(s, { ...learn, action: "learn-expanded" })).toBeNull();
  expect(
    updateWilder(s, { ...learn, powerIds: [learn.powerIds[0], learn.powerIds[0]] }),
  ).toBeNull();
  s = updateWilder(s, learn) as Classic;
  expect(s?.details?.psionics?.powers).toHaveLength(2);
  expect(updateWilder(s, learn)).toBeNull();
  const recover = { ...cmd, action: "recover", gameDay: 2, confirmed: true };
  expect(updateWilder(s, { ...recover, confirmed: undefined })).toBeNull();
  const rested = updateWilder(s, recover) as Classic;
  expect(rested.details?.wilder?.lastRecoveryDay).toBe(2);
  expect(updateWilder(rested, recover)).toBeNull();
});
it("applies a surge's free augmentation, euphoria and enervation with exact encounter expiry", () => {
  let s = make(6);
  s = updateWilder(s, {
    ...cmd,
    action: "learn",
    powerIds: ["srd35-power-body-adjustment", "srd35-power-body-purification"],
  }) as Classic;
  s = {
    ...s,
    details: {
      ...s.details,
      combat: {
        ...s.details!.combat,
        armorClass: { armor: 3 },
        hitPoints: { maximum: 50, current: 10 },
      },
    },
  };
  const manifest = {
    ...cmd,
    ...mark,
    action: "manifest",
    powerId: "srd35-power-body-adjustment",
    points: 7,
    surge: 2,
    confirmed: true,
  };
  const success = updateWilder(s, manifest, clock, (sides) => sides) as Classic;
  expect(success.details?.combat?.hitPoints?.current).toBe(34);
  expect(success.details?.psionics?.currentPowerPoints).toBe(42);
  expect(success.details?.wilder?.lastSurge).toMatchObject({
    enervated: false,
    intensity: 2,
    pointsLost: 0,
  });
  expect(wilderEuphoria(success)).toBe(1);
  const stats = campaignRulesEngine.evaluate(pin, success)?.statistics;
  expect(stats?.find((x) => x.key === "armorClass.touch")?.value).toBe(15);
  expect(stats?.find((x) => x.key === "save.will")?.value).toBe(6);
  const bad = updateWilder(s, manifest, clock, (sides) => (sides === 100 ? 1 : sides)) as Classic;
  expect(bad.details?.psionics?.currentPowerPoints).toBe(36);
  expect(wilderEnervated(bad)).toBe(true);
  expect(classicConditionState(bad).canAttack).toBe(false);
  expect(updateWilder(bad, manifest, clock)).toBeNull();
  expect(
    wilderEnervated(expireEncounterSpellEffects(bad, clock.encounterId, 4, false, 13) as Classic),
  ).toBe(false);
  expect(
    wilderEuphoria(
      expireEncounterSpellEffects(success, clock.encounterId, 5, false, 14) as Classic,
    ),
  ).toBe(0);
  expect(updateWilder(s, { ...manifest, surge: 3 }, clock)).toBeNull();
  expect(updateWilder(s, { ...manifest, encounterVersion: 11 }, clock)).toBeNull();
  expect(updateWilder(s, { ...manifest, points: 6 }, clock)).toBeNull();
  expect(updateWilder(s, { ...manifest, metapsionic: "empower-power" }, clock)).toBeNull();
  expect(updateWilder(s, manifest, clock, () => 0)).toBeNull();
  const purify = updateWilder(
    { ...s, details: { ...s.details, abilities: { damage: { str: 5 } } } },
    { ...manifest, powerId: "srd35-power-body-purification", ability: "str" },
    clock,
    (sides) => sides,
  ) as Classic;
  expect(purify.details?.abilities?.damage?.str).toBe(1);
});
it("caps touch AC, and computes volatile mind surcharge without augmentation", () => {
  const s = make(17);
  const psi = s.details!.psionics!;
  expect(wilderVolatileCost(s, "srd35-power-mindlink")).toBe(4);
  expect(wilderVolatileCost(s, "srd35-power-body-adjustment")).toBe(0);
  const lower = updateWilder(
    s,
    { ...cmd, ...mark, action: "lower-volatile", confirmed: true },
    clock,
  ) as Classic;
  expect(wilderVolatileCost(lower, "srd35-power-mindlink")).toBe(0);
  expect(
    updateWilder(lower, { ...cmd, ...mark, action: "lower-volatile", confirmed: true }, clock),
  ).toBeNull();
  expect(
    wilderVolatileCost(
      expireEncounterSpellEffects(lower, clock.encounterId, 4, false, 12) as Classic,
      "srd35-power-mindlink",
    ),
  ).toBe(4);
  expect(payVolatileMind({ ...psi, currentPowerPoints: 7 }, 5, 4)).toMatchObject({
    failed: true,
    psionics: { currentPowerPoints: 0 },
  });
  expect(payVolatileMind({ ...psi, currentPowerPoints: 10 }, 5, 4)).toMatchObject({
    failed: false,
    psionics: { currentPowerPoints: 1 },
  });
  expect(payVolatileMind({ ...psi, currentPowerPoints: 3 }, 5, 4)).toBeNull();
  expect(payVolatileMind(psi, 0, 4)).toBeNull();
});
