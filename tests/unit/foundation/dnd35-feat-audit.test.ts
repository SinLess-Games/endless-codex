import { expect, it } from "vitest";
import {
  CampaignSystem,
  newBuiltInSheet,
  type CharacterSheet,
} from "@/shared/schemas/campaign-persistence";
import {
  resolvePsionicDispel,
  specialAttackSave,
  resolveSpecialAttack,
  armorProficient,
} from "@/shared/rules-engine/dnd35-feat-first-ten";
import {
  resolveAlchemyUse,
  tickAlchemy,
  alchemicalDamage,
} from "@/shared/rules-engine/dnd35-alchemy-use";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { classicConditionState } from "@/shared/rules-engine/dnd35-conditions";
import { expireEncounterSpellEffects } from "@/shared/rules-engine/spell-expiration";
type Classic = Extract<CharacterSheet, { system: CampaignSystem.Dnd35 }>;
const clock = {
  status: "active",
  encounterId: crypto.randomUUID(),
  version: 1,
  round: 1,
  order: [{ characterId: "hero" }, { characterId: "foe" }],
  turn: 0,
};
const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const base = {
  ...newBuiltInSheet(CampaignSystem.Dnd35),
  abilityScores: { str: 16, dex: 16, con: 16, int: 18, wis: 18, cha: 18 },
  details: {
    identity: { size: "medium" },
    combat: {
      baseAttackBonus: 8,
      armorClass: {},
      hitPoints: { current: 50, maximum: 50 },
      savingThrows: { fortitude: { base: 2 }, reflex: { base: 2 } },
    },
    psionics: {
      manifesterLevel: 10,
      maximumPowerPoints: 30,
      currentPowerPoints: 30,
      powers: [{ powerId: "srd35-power-dispel-psionics", level: 3 }],
    },
  },
} as Classic;
const cmd = {
  operationId: crypto.randomUUID(),
  expectedBranch: 0,
  characterId: "hero",
  expectedRevision: 1,
  targetId: "foe",
  targetRevision: 1,
  encounterId: clock.encounterId,
  encounterVersion: clock.version,
  confirmed: true,
  distanceFeet: 10,
};
it("dispels timed effects with antipsionic protection and spends points independently of outcome", () => {
  const normal = {
    conditionId: "shaken",
    sourceId: "spell",
    spellEncounterId: clock.encounterId,
    spellCasterLevel: 8,
    spellExpiresRound: 4,
  };
  const target = {
    ...base,
    details: {
      ...base.details,
      conditions: [
        normal,
        { ...normal, conditionId: "dazed", antipsionicDispel: true },
        { conditionId: "fatigued" },
      ],
    },
  } as Classic;
  const r = resolvePsionicDispel(base, target, { ...cmd, points: 5 }, clock, () => 10)!;
  expect(r.removed).toBe(1);
  expect(r.checks.map((x) => x.dc)).toEqual([19, 23]);
  expect(r.sheet.details?.psionics?.currentPowerPoints).toBe(25);
  expect(r.targetSheet.details?.conditions?.map((x) => x.conditionId)).toEqual([
    "dazed",
    "fatigued",
  ]);
  expect(resolvePsionicDispel(base, target, { ...cmd, points: 7 }, clock, () => 10)?.removed).toBe(
    2,
  );
  for (const x of [
    { points: 11 },
    { distanceFeet: 301, points: 5 },
    { points: 5, targetId: "hero" },
    { points: 5, encounterVersion: 2 },
  ])
    expect(resolvePsionicDispel(base, target, { ...cmd, ...x }, clock, () => 10)).toBeNull();
  expect(resolvePsionicDispel(base, target, { ...cmd, points: 5 }, clock, () => 21)).toBeNull();
  expect(
    resolvePsionicDispel(
      { ...base, details: { ...base.details, psionics: undefined } },
      target,
      { ...cmd, points: 5 },
      clock,
      () => 10,
    ),
  ).toBeNull();
});
function item(key: string) {
  return {
    schemaVersion: 1,
    kind: "equipment",
    id: "srd35-equipment-" + key,
    revision: 1,
    ruleset: pin,
    name: key,
    metadata: {
      visibility: "catalog",
      tags: [],
      source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
    },
    data: { price: { amount: 10, denomination: "gp" } },
  };
}
function action(key: string, self = false) {
  return {
    ...cmd,
    inventoryEntryId: "entry",
    itemId: item(key).id,
    itemRevision: 1,
    ...(self ? { targetId: "hero", distanceFeet: 0 } : {}),
  };
}
function aug(key: string) {
  return {
    ...base,
    details: {
      ...base.details,
      augmentedAlchemyItems: [{ inventoryEntryId: "entry", itemId: item(key).id }],
    },
  } as Classic;
}
const use = (key: string, self = false, roll: (n: number) => number = (n) => n) =>
  resolveAlchemyUse(aug(key), self ? aug(key) : base, item(key), action(key, self), clock, 1, roll);
it("actually uses an augmented item, applies its damage and removes its provenance only once", () => {
  const acid = use("acid")!;
  expect(acid.damage).toBe(12);
  expect(acid.targetSheet.details?.combat?.hitPoints?.current).toBe(38);
  expect(acid.sheet.details?.augmentedAlchemyItems).toEqual([]);
  const fire = use("alchemist-s-fire")!;
  expect(fire.targetSheet.details?.alchemicalEffects?.[0]).toMatchObject({
    kind: "burning",
    amount: 2,
  });
  expect(
    tickAlchemy(fire.targetSheet, clock.encounterId, 2, () => 6)?.details?.combat?.hitPoints
      ?.current,
  ).toBe(26);
  expect(tickAlchemy(fire.targetSheet, clock.encounterId, 1, () => 6)).toBeNull();
  expect(use("acid", false, () => 1)?.hit).toBe(false);
  expect(use("acid", false, () => 21)).toBeNull();
  expect(
    resolveAlchemyUse(aug("acid"), base, item("acid"), action("acid"), clock, 2, () => 20),
  ).toBeNull();
  const resistant = {
    ...base,
    details: {
      ...base.details,
      combat: {
        ...base.details?.combat,
        energyResistance: [{ typeId: "acid", amount: 5 }],
        hitPoints: { current: 50, maximum: 50, temporary: 3 },
      },
    },
  } as Classic;
  expect(alchemicalDamage(resistant, 12, "acid")?.details?.combat?.hitPoints?.current).toBe(46);
});
it("applies duration and area augmentation, and expires persistent encounter effects", () => {
  const ant = use("antitoxin", true)!;
  expect(ant.duration).toBe(1200);
  expect(use("sunrod", true)?.duration).toBe(7200);
  expect(use("smokestick", true)?.sheet.details?.alchemicalEffects?.[0]?.areaFeet).toBe(20);
  expect(
    expireEncounterSpellEffects(ant.sheet, clock.encounterId, 1201, false)?.details
      ?.alchemicalEffects,
  ).toEqual([]);
  let i = 0;
  const t = use("tanglefoot-bag", false, (n) => (n === 20 ? (++i === 1 ? 20 : 1) : n))!;
  expect(t.duration).toBe(16);
  expect(classicConditionState(t.targetSheet as Classic).has("entangled", "checked")).toBe(true);
  i = 0;
  const thunder = use("thunderstone", false, (n) => (n === 20 ? (++i === 1 ? 20 : 1) : n))!;
  expect(thunder.duration).toBe(1200);
  expect(classicConditionState(thunder.targetSheet as Classic).has("deafened")).toBe(true);
  expect(use("tindertwig", true)).toBeNull();
  expect(
    resolveAlchemyUse(
      base,
      base,
      item("tanglefoot-bag"),
      { ...action("tanglefoot-bag"), underwater: true },
      clock,
      1,
      () => 20,
    ),
  ).toBeNull();
  expect(
    resolveAlchemyUse(
      base,
      base,
      item("acid"),
      { ...action("acid"), distanceFeet: 51 },
      clock,
      1,
      () => 20,
    ),
  ).toBeNull();
  expect(
    armorProficient(
      { ...base, details: { ...base.details, proficiencies: { armorIds: ["heavy"] } } },
      "light",
    ),
  ).toBe(true);
});

it("applies Ability Focus to a generic recorded creature special-save DC", () => {
  const actor = {
    ...base,
    details: {
      ...base.details,
      features: [
        {
          featureId: "breath",
          category: "supernatural",
          specialAttack: true,
          specialSave: { dc: 15, kind: "reflex" },
        },
      ],
      feats: [{ featId: "ability-focus", choice: "breath" }],
    },
  } as Classic;
  expect(specialAttackSave(actor, base, "breath", 5, () => 10)).toMatchObject({
    dc: 17,
    success: false,
  });
  expect(specialAttackSave(actor, base, "breath", 5, () => 12)?.success).toBe(true);
  expect(specialAttackSave(actor, base, "breath", 100, () => 1)?.success).toBe(false);
  expect(specialAttackSave(actor, base, "breath", 0, () => 20)?.success).toBe(true);
  expect(specialAttackSave(actor, base, "missing", 5, () => 20)).toBeNull();
  expect(specialAttackSave(actor, base, "breath", 5, () => 21)).toBeNull();
  expect(specialAttackSave(actor, base, "breath", NaN, () => 20)).toBeNull();
  const immune = {
    ...base,
    details: { ...base.details, combat: { ...base.details?.combat, immunities: ["breath"] } },
  };
  expect(specialAttackSave(actor, immune, "breath", 0, () => 1)).toMatchObject({
    success: true,
    immune: true,
  });
});

it("resolves and spends a limited-use special attack through server-owned save stats", () => {
  const actor = {
    ...base,
    details: {
      ...base.details,
      features: [
        {
          featureId: "breath",
          category: "supernatural",
          specialAttack: true,
          specialSave: { dc: 15, kind: "reflex" },
          uses: { id: "breath", maximum: 1, used: 0 },
        },
      ],
      feats: [{ featId: "ability-focus", choice: "breath" }],
    },
  } as Classic;
  const { distanceFeet: _, ...rest } = cmd;
  const action = { ...rest, featureId: "breath" };
  const saveModifier = (sheet: Classic, kind: string) =>
    campaignRulesEngine.evaluate(pin, sheet)?.statistics.find((x) => x.key === "save." + kind)
      ?.value;
  const result = resolveSpecialAttack(actor, base, action, clock, () => 10, saveModifier)!;
  expect(result.result).toMatchObject({ dc: 17, success: false, modifier: 5 });
  expect(result.sheet.details?.features?.[0]?.uses?.used).toBe(1);
  expect(
    resolveSpecialAttack(result.sheet, base, action, clock, () => 20, saveModifier),
  ).toBeNull();
  expect(
    resolveSpecialAttack(
      actor,
      base,
      { ...action, targetId: "hero" },
      clock,
      () => 20,
      saveModifier,
    ),
  ).toBeNull();
  expect(
    resolveSpecialAttack(
      actor,
      base,
      { ...action, featureId: "other" },
      clock,
      () => 20,
      saveModifier,
    ),
  ).toBeNull();
  expect(
    resolveSpecialAttack(actor, base, action, { ...clock, version: 2 }, () => 20, saveModifier),
  ).toBeNull();
  expect(resolveSpecialAttack(actor, base, action, clock, () => 21, saveModifier)).toBeNull();
});
