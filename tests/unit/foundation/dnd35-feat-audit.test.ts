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
  updateFirstTen,
  armorProficient,
} from "@/shared/rules-engine/dnd35-feat-first-ten";
import {
  resolveAlchemyUse,
  resolveAlchemySplash,
  resolveAlchemyCondition,
  attachAlchemy,
  advanceElapsedAlchemy,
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

it("uses confirmed splash distances, doubled splash damage and area saves", () => {
  const c = {
    ...action("acid"),
    impactConfirmed: true,
    splashTargets: [{ characterId: "third", revision: 1, distanceFeet: 5 }],
  };
  expect(
    resolveAlchemySplash(base, item("acid"), c, clock, true, true, () => 1)?.details?.combat
      ?.hitPoints?.current,
  ).toBe(48);
  expect(
    resolveAlchemySplash(base, item("acid"), c, clock, false, false, () => 1)?.details?.combat
      ?.hitPoints?.current,
  ).toBe(49);
  expect(
    resolveAlchemySplash(
      base,
      item("acid"),
      { ...c, impactConfirmed: undefined },
      clock,
      true,
      true,
      () => 1,
    ),
  ).toBeNull();
  expect(
    resolveAlchemySplash(
      base,
      item("acid"),
      { ...c, splashTargets: [{ ...c.splashTargets[0], distanceFeet: 6 }] },
      clock,
      true,
      true,
      () => 1,
    ),
  ).toBeNull();
  const t = { ...c, itemId: item("thunderstone").id };
  expect(
    resolveAlchemySplash(base, item("thunderstone"), t, clock, true, true, () => 1)?.details
      ?.alchemicalEffects,
  ).toMatchObject([{ kind: "deafened", expiresRound: 1201 }]);
  expect(resolveAlchemySplash(base, item("thunderstone"), t, clock, true, false, () => 20)).toEqual(
    base,
  );
  expect(
    resolveAlchemySplash(base, item("thunderstone"), t, clock, false, true, () => 1),
  ).toBeNull();
});
it("uses the actor's own turn to extinguish or escape a tracked game effect", () => {
  const actor = {
    ...base,
    details: {
      ...base.details,
      alchemicalEffects: [
        { kind: "burning", encounterId: clock.encounterId, expiresRound: 2, amount: 2 },
        { kind: "entangle", encounterId: clock.encounterId, expiresRound: 5, amount: 1 },
        { kind: "smoke", encounterId: clock.encounterId, expiresRound: 2, areaFeet: 20 },
      ],
    },
  } as Classic;
  const c = {
    operationId: cmd.operationId,
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "hero",
    encounterId: clock.encounterId,
    encounterVersion: 1,
    confirmed: true,
    action: "extinguish",
  };
  expect(resolveAlchemyCondition(actor, c, clock, () => 1)?.result.success).toBe(false);
  expect(
    resolveAlchemyCondition(actor, { ...c, rollingOnGround: true }, clock, () => 10)?.result
      .success,
  ).toBe(true);
  expect(
    resolveAlchemyCondition(
      actor,
      { ...c, magicalExtinguish: true },
      clock,
      () => 1,
    )?.sheet.details?.alchemicalEffects?.some((x) => x.kind === "burning"),
  ).toBe(false);
  expect(
    resolveAlchemyCondition(
      actor,
      { ...c, action: "break-free" },
      clock,
      () => 20,
    )?.sheet.details?.alchemicalEffects?.find((x) => x.kind === "entangle")?.amount,
  ).toBe(0);
  expect(
    resolveAlchemyCondition(actor, { ...c, action: "break-free" }, clock, () => 1)?.result.success,
  ).toBe(false);
  expect(
    resolveAlchemyCondition(actor, { ...c, action: "clear-smoke" }, clock, () => 1)?.result.success,
  ).toBe(true);
  expect(resolveAlchemyCondition(base, c, clock, () => 20)).toBeNull();
  expect(resolveAlchemyCondition(actor, c, { ...clock, version: 2 }, () => 20)).toBeNull();
  expect(resolveAlchemyCondition(actor, c, clock, () => 21)).toBeNull();
});

it("rejects malformed alchemy, stale or off-turn actions, wrong item identity and missing target statistics", () => {
  const c = action("acid");
  const invalid = [
    {},
    { ...c, itemRevision: 2 },
    { ...c, itemId: "other" },
    { ...c, encounterVersion: 2 },
    { ...c, characterId: "foe" },
    { ...c, targetId: "absent" },
    { ...c, targetId: "hero" },
    { ...c, distanceFeet: 0 },
  ];
  for (const x of invalid)
    expect(resolveAlchemyUse(base, base, item("acid"), x, clock, 1, () => 20)).toBeNull();
  expect(resolveAlchemyUse({}, base, item("acid"), c, clock, 1, () => 20)).toBeNull();
  expect(resolveAlchemyUse(base, {}, item("acid"), c, clock, 1, () => 20)).toBeNull();
  expect(resolveAlchemyUse(base, base, {}, c, clock, 1, () => 20)).toBeNull();
  expect(resolveAlchemyUse(base, base, item("acid"), c, clock, 0, () => 20)).toBeNull();
  expect(
    resolveAlchemyUse(
      base,
      base,
      { ...item("acid"), metadata: { ...item("acid").metadata, visibility: "private" } },
      c,
      clock,
      1,
      () => 20,
    ),
  ).toBeNull();
  expect(
    resolveAlchemyUse(base, base, item("acid"), c, { ...clock, status: "ended" }, 1, () => 20),
  ).toBeNull();
  expect(
    resolveAlchemyUse(base, base, item("acid"), c, { ...clock, turn: 1 }, 1, () => 20),
  ).toBeNull();
  const noCombat = { ...base, details: { ...base.details, combat: undefined } } as Classic;
  expect(resolveAlchemyUse(base, noCombat, item("acid"), c, clock, 1, () => 20)).toBeNull();
  expect(alchemicalDamage(noCombat, 5, "fire")).toBeNull();
  const immune = {
    ...base,
    details: { ...base.details, combat: { ...base.details?.combat, immunities: ["fire-damage"] } },
  } as Classic;
  expect(alchemicalDamage(immune, 5, "fire")?.details?.combat?.hitPoints?.current).toBe(50);
  const crowd = {
    ...c,
    impactConfirmed: true,
    splashTargets: [{ characterId: "third", revision: 1, distanceFeet: 5 }],
  };
  expect(resolveAlchemySplash({}, item("acid"), crowd, clock, true, true, () => 1)).toBeNull();
  expect(resolveAlchemySplash(base, {}, crowd, clock, true, true, () => 1)).toBeNull();
  expect(resolveAlchemySplash(base, item("acid"), {}, clock, true, true, () => 1)).toBeNull();
  expect(
    resolveAlchemySplash(base, item("thunderstone"), crowd, clock, true, true, () => 21),
  ).toBeNull();
  expect(
    resolveAlchemySplash(noCombat, item("thunderstone"), crowd, clock, true, true, () => 1),
  ).toBeNull();
  expect(resolveAlchemySplash(base, item("sunrod"), crowd, clock, true, true, () => 1)).toBeNull();
  expect(
    resolveAlchemySplash(
      base,
      item("acid"),
      { ...crowd, splashTargets: [] },
      clock,
      true,
      true,
      () => 1,
    ),
  ).toBeNull();
  expect(tickAlchemy({}, clock.encounterId, 2, () => 6)).toBeNull();
  const fire = use("alchemist-s-fire")!;
  expect(tickAlchemy(fire.targetSheet, clock.encounterId, 2, () => 0)).toBeNull();
  const self = action("antitoxin", true);
  expect(
    resolveAlchemyUse(
      base,
      base,
      item("antitoxin"),
      { ...self, distanceFeet: 1 },
      clock,
      1,
      () => 20,
    ),
  ).toBeNull();
  expect(
    resolveAlchemyUse(
      base,
      base,
      item("antitoxin"),
      { ...self, targetId: "foe" },
      clock,
      1,
      () => 20,
    ),
  ).toBeNull();
});

it("reports lighting and smoke on the evaluated sheet, with valid fallback ranges", () => {
  const bare = {
    ...base,
    details: {
      ...base.details,
      alchemicalEffects: [
        { kind: "sunrod", encounterId: clock.encounterId, expiresRound: 10 },
        { kind: "smoke", encounterId: clock.encounterId, expiresRound: 10 },
      ],
    },
  } as Classic;
  const stats = campaignRulesEngine.evaluate(pin, bare)?.statistics;
  expect(stats?.find((x) => x.key === "light.brightRadius")?.value).toBe(30);
  expect(stats?.find((x) => x.key === "light.shadowyRadius")?.value).toBe(60);
  expect(stats?.find((x) => x.key === "terrain.smokeCube")?.value).toBe(10);
  expect(classicConditionState(bare).targetConcealment).toBe(20);
  const explicit = {
    ...base,
    details: {
      ...base.details,
      alchemicalEffects: [
        {
          kind: "sunrod",
          encounterId: clock.encounterId,
          expiresRound: 10,
          amount: 30,
          areaFeet: 60,
        },
        { kind: "smoke", encounterId: clock.encounterId, expiresRound: 10, areaFeet: 20 },
      ],
    },
  } as Classic;
  expect(
    campaignRulesEngine
      .evaluate(pin, explicit)
      ?.statistics.find((x) => x.key === "terrain.smokeCube")?.value,
  ).toBe(20);
  const c = {
    operationId: cmd.operationId,
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "hero",
    encounterId: clock.encounterId,
    encounterVersion: 1,
    confirmed: true,
    action: "clear-smoke",
  };
  expect(resolveAlchemyCondition(bare, c, { ...clock, status: "ended" }, () => 20)).toBeNull();
  expect(resolveAlchemyCondition(bare, c, { ...clock, turn: 1 }, () => 20)).toBeNull();
  expect(
    resolveAlchemyCondition(bare, c, { ...clock, encounterId: crypto.randomUUID() }, () => 20),
  ).toBeNull();
  expect(resolveAlchemyCondition({}, c, clock, () => 20)).toBeNull();
  expect(resolveAlchemyCondition(bare, {}, clock, () => 20)).toBeNull();
});

it("preserves elapsed durations across encounters and advances only confirmed time", () => {
  const ant = use("antitoxin", true)!;
  const ended = expireEncounterSpellEffects(ant.sheet, clock.encounterId, 11, true)!;
  expect(ended.details?.alchemicalEffects).toMatchObject([{ expiresRound: 1190 }]);
  expect(ended.details?.alchemicalEffects?.[0].encounterId).toBeUndefined();
  const passed = advanceElapsedAlchemy(ended, 100, () => 1)!;
  expect(passed.details?.alchemicalEffects?.[0].expiresRound).toBe(1090);
  const nextId = crypto.randomUUID(),
    attached = attachAlchemy(passed, nextId)!;
  expect(attached.details?.alchemicalEffects?.[0]).toMatchObject({
    encounterId: nextId,
    expiresRound: 1091,
  });
  expect(attachAlchemy(attached, nextId)).toBeNull();
  expect(advanceElapsedAlchemy(attached, 100, () => 1)).toBeNull();
  expect(advanceElapsedAlchemy(passed, 1090, () => 1)?.details?.alchemicalEffects).toEqual([]);
  for (const n of [0, -1, 1.5, 10000001])
    expect(advanceElapsedAlchemy(ended, n, () => 1)).toBeNull();
  expect(advanceElapsedAlchemy({}, 1, () => 1)).toBeNull();
  expect(attachAlchemy({}, nextId)).toBeNull();
  const fire = use("alchemist-s-fire")!;
  const outside = expireEncounterSpellEffects(fire.targetSheet, clock.encounterId, 1, true)!;
  expect(advanceElapsedAlchemy(outside, 1, () => 6)?.details?.combat?.hitPoints?.current).toBe(26);
  expect(advanceElapsedAlchemy(outside, 1, () => 0)).toBeNull();
  const c = {
    operationId: cmd.operationId,
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "hero",
    confirmed: true,
    action: "advance-time",
    elapsedRounds: 100,
  };
  expect(resolveAlchemyCondition(ended, c, undefined, () => 1)?.result).toEqual({
    elapsedRounds: 100,
  });
  expect(resolveAlchemyCondition(ended, c, clock, () => 1)).toBeNull();
  expect(
    resolveAlchemyCondition(ended, { ...c, elapsedRounds: undefined }, undefined, () => 1),
  ).toBeNull();
  expect(
    resolveAlchemyCondition(ended, { ...c, encounterId: clock.encounterId }, undefined, () => 1),
  ).toBeNull();
});

it("registers a protected special attack and applies its save-linked damage or condition", () => {
  const reg = {
    operationId: cmd.operationId,
    expectedBranch: 0,
    expectedRevision: 1,
    characterId: "hero",
    confirmed: true,
    action: "register-special-attack",
  };
  const feature = {
    featureId: "breath",
    dc: 15,
    kind: "reflex",
    effect: { kind: "damage", type: "fire", count: 2, sides: 6, halfOnSave: true },
    uses: 2,
  };
  const a = updateFirstTen(base, { ...reg, specialFeature: feature })!.sheet as Classic;
  expect(updateFirstTen(a, { ...reg, specialFeature: feature })).toBeNull();
  expect(updateFirstTen(base, reg)).toBeNull();
  const focused = updateFirstTen(a, {
    ...reg,
    action: "grant-feat",
    featId: "ability-focus",
    choice: "breath",
  })!.sheet as Classic;
  const { distanceFeet: _, ...rest } = cmd;
  const action = { ...rest, featureId: "breath" };
  const mod = (sheet: Classic, kind: string) =>
    campaignRulesEngine.evaluate(pin, sheet)?.statistics.find((x) => x.key === "save." + kind)
      ?.value;
  const hit = resolveSpecialAttack(focused, base, action, clock, (n) => (n === 20 ? 10 : n), mod)!;
  expect(hit.result).toMatchObject({ dc: 17, success: false, damage: 12, targetChanged: true });
  expect(hit.targetSheet.details?.combat?.hitPoints?.current).toBe(38);
  expect(resolveSpecialAttack(focused, base, action, clock, (n) => n, mod)?.result.damage).toBe(6);
  const immune = {
    ...base,
    details: { ...base.details, combat: { ...base.details?.combat, immunities: ["fire"] } },
  } as Classic;
  expect(resolveSpecialAttack(focused, immune, action, clock, (n) => n, mod)?.result.damage).toBe(
    0,
  );
  expect(
    resolveSpecialAttack(focused, base, action, clock, (n) => (n === 20 ? 1 : 0), mod),
  ).toBeNull();
  const condition = updateFirstTen(base, {
    ...reg,
    specialFeature: {
      ...feature,
      featureId: "daze",
      effect: { kind: "condition", condition: "dazed", rounds: 2 },
    },
  })!.sheet as Classic;
  const c = resolveSpecialAttack(
    condition,
    base,
    { ...action, featureId: "daze" },
    clock,
    () => 1,
    mod,
  )!;
  expect(c.targetSheet.details?.conditions).toMatchObject([
    { conditionId: "dazed", spellExpiresRound: 3 },
  ]);
  expect(
    resolveSpecialAttack(condition, base, { ...action, featureId: "daze" }, clock, () => 20, mod)
      ?.result.targetChanged,
  ).toBe(false);
  const immuneCondition = {
    ...base,
    details: { ...base.details, combat: { ...base.details?.combat, immunities: ["dazed"] } },
  };
  expect(
    resolveSpecialAttack(
      condition,
      immuneCondition,
      { ...action, featureId: "daze" },
      clock,
      () => 1,
      mod,
    )?.result.immune,
  ).toBe(true);
});

it("triggers Controlled Immolation from actual alchemical ignition, not direct fire immunity", () => {
  const burningTarget = {
    ...base,
    details: {
      ...base.details,
      feats: [{ featId: "controlled-immolation" }],
      featContext: { spelltouchedEnabled: true, spellExposure: ["fireball"] },
    },
  };
  const got = resolveAlchemyUse(
    aug("alchemist-s-fire"),
    burningTarget,
    item("alchemist-s-fire"),
    action("alchemist-s-fire"),
    clock,
    1,
    (n) => n,
  )!;
  expect(got).toMatchObject({
    damage: 12,
    targetSheet: {
      details: {
        combat: { hitPoints: { current: 38 } },
        featContext: {
          immolation: {
            encounterId: clock.encounterId,
            expiresVersion: clock.version + 4 * clock.order.length,
          },
        },
      },
    },
  });
  expect(got.targetSheet.details?.alchemicalEffects ?? []).toEqual([]);
});
