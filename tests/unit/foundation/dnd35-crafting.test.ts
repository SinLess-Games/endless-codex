import { describe, expect, it } from "vitest";
import {
  advanceMagicCraft,
  creationFeats,
  creationCategories,
  equipmentEnchantPrice,
  standardMagicCraftCosts,
  mundaneCraftCosts,
  spendCraftCopper,
  walletCopper,
} from "@/shared/rules-engine/dnd35-crafting";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
const pin = { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 };
const op = "10000000-0000-4000-8000-000000000001";
const wallet = { cp: 0, sp: 0, gp: 10000, pp: 0 };
function fixture(family: (typeof creationCategories)[number] = "ring", basePriceCopper = 200000) {
  return {
    schemaVersion: 1,
    kind:
      family === "scroll" || family === "potion" || family === "oil" ? "consumable" : "magic-item",
    id: "fixture-item",
    revision: 1,
    ruleset: pin,
    name: "Craft fixture",
    metadata: {
      visibility: "catalog",
      tags: [],
      source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
    },
    data: {
      category: family,
      price: { amount: basePriceCopper, denomination: "cp" },
      ...(["wand", "staff"].includes(family) ? { maximumCharges: 50 } : {}),
    },
    extension: {
      dnd35CraftRecipe: {
        family,
        basePriceCopper,
        minimumCasterLevel: 1,
        ...(family === "construct"
          ? { constructHp: 30, constructMaterialCopper: 100000, constructExperience: 80 }
          : {}),
        charges: ["wand", "staff"].includes(family) ? 50 : 1,
        prerequisites: [{ spellId: "fixture-spell", ranks: [{ sourceId: "wizard", level: 1 }] }],
      },
    },
  };
}
function sheet(family: (typeof creationCategories)[number] = "ring") {
  return {
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    experience: 50000,
    details: {
      feats: [
        { featId: creationFeats[family][0] },
        ...(family === "construct"
          ? [{ featId: "craft-magic-arms-and-armor" }, { featId: "craft-wondrous-item" }]
          : []),
      ],
      spellcasting: [
        {
          sourceId: "wizard",
          tradition: "arcane",
          castingMode: "prepared",
          casterLevel: 20,
          slots: [{ level: 1, base: 4 }],
          spells: [{ spellId: "fixture-spell", level: 1, known: true, prepared: 4 }],
        },
      ],
    },
  };
}
const cmd = {
  operationId: op,
  itemId: "fixture-item",
  itemRevision: 1,
  sourceId: "wizard",
  stage: "start" as const,
  workDay: 1,
};
describe("reviewed crafting projects", () => {
  it("has every core item creation category and rejects unreviewed or forbidden items", () => {
    for (const family of creationCategories) {
      expect(advanceMagicCraft(sheet(family), fixture(family), cmd, wallet)).not.toBeNull();
    }
    const e = fixture();
    for (const value of [
      { ...e, extension: {} },
      { ...e, data: { ...e.data, artifactRank: "minor" } },
      { ...e, data: { ...e.data, unique: true } },
      { ...e, data: { ...e.data, category: "legacy" } },
      { ...e, revision: 2 },
      { ...e, metadata: { ...e.metadata, visibility: "private" } },
      { ...e, ruleset: { ...pin, rulesetVersion: 2 } },
      { ...e, data: { ...e.data, price: { amount: 1, denomination: "gp" } } },
    ])
      expect(advanceMagicCraft(sheet(), value, cmd, wallet)).toBeNull();
    expect(advanceMagicCraft({}, e, cmd, wallet)).toBeNull();
    expect(advanceMagicCraft(sheet(), e, { ...cmd, itemId: "other" }, wallet)).toBeNull();
  });
  it("pays once at start, checks each daily slot, and only creates at completion", () => {
    const e = fixture(),
      first = advanceMagicCraft(sheet(), e, cmd, wallet);
    expect(first).toMatchObject({
      quantity: 0,
      copperSpent: 100000,
      experienceSpent: 80,
      days: 2,
      projectId: op,
      wallet: { gp: 9000 },
    });
    expect(first?.sheet.details?.magicCraftProjects).toMatchObject([
      { workedDays: 1, totalDays: 2 },
    ]);
    const work = { ...cmd, stage: "work" as const, projectId: op, workDay: 2 };
    expect(advanceMagicCraft(first?.sheet, e, { ...work, workDay: 1 }, first!.wallet)).toBeNull();
    expect(advanceMagicCraft(first?.sheet, e, { ...cmd, workDay: 2 }, first!.wallet)).toBeNull();
    expect(
      advanceMagicCraft(first?.sheet, e, { ...work, projectId: "other" }, first!.wallet),
    ).toBeNull();
    const last = advanceMagicCraft(first?.sheet, e, work, first!.wallet);
    expect(last).toMatchObject({
      quantity: 1,
      copperSpent: 0,
      experienceSpent: 0,
      wallet: { gp: 9000 },
      sheet: { details: { magicCraftProjects: [], spellcasting: [{ slots: [{ used: 2 }] }] } },
    });
    expect(advanceMagicCraft(last?.sheet, e, { ...work, workDay: 3 }, last!.wallet)).toBeNull();
    const cancelled = advanceMagicCraft(
      first?.sheet,
      e,
      { ...work, stage: "cancel" },
      first!.wallet,
    );
    expect(cancelled).toMatchObject({
      quantity: 0,
      wallet: { gp: 9000 },
      sheet: { details: { magicCraftProjects: [] } },
    });
  });
  it("fails closed for insufficient resources, feats, caster level, daily prerequisite slots, and working conditions", () => {
    const e = fixture(),
      base = sheet();
    const modify = (details: object) => ({ ...base, details: { ...base.details, ...details } });
    const source = (s: object) =>
      modify({ spellcasting: [{ ...base.details.spellcasting[0], ...s }] });
    for (const bad of [
      modify({ feats: [] }),
      modify({ spellcasting: [] }),
      source({ casterLevel: 11 }),
      source({ slots: [{ level: 1, base: 1, used: 1 }] }),
      source({ spells: [] }),
      source({ spells: [{ spellId: "fixture-spell", level: 1, prepared: 0 }] }),
      source({ castingMode: "other" }),
      source({
        castingMode: "spontaneous",
        spells: [{ spellId: "fixture-spell", level: 1, known: false }],
      }),
      source({ lastPreparationDay: 2 }),
      modify({ conditions: [{ conditionId: "stunned" }] }),
      { ...base, experience: 0 },
    ])
      expect(advanceMagicCraft(bad, e, cmd, wallet)).toBeNull();
    expect(advanceMagicCraft(base, e, cmd, { ...wallet, gp: 0 })).toBeNull();
    expect(advanceMagicCraft(base, e, { ...cmd, workDay: 0 }, wallet)).toBeNull();
    expect(advanceMagicCraft(base, e, { ...cmd, stage: "cancel" }, wallet)).toBeNull();
    const extra = {
      ...e,
      extension: { dnd35CraftRecipe: { ...e.extension.dnd35CraftRecipe, extraFeats: ["extra"] } },
    };
    expect(advanceMagicCraft(base, extra, cmd, wallet)).toBeNull();
    expect(
      advanceMagicCraft(source({ castingMode: "spontaneous" }), e, cmd, wallet),
    ).not.toBeNull();
  });
  it("calculates precise costs, change, enhancement limits and mundane materials", () => {
    expect(spendCraftCopper({ cp: 0, sp: 0, gp: 0, pp: 1 }, 625)).toEqual({
      cp: 5,
      sp: 7,
      gp: 3,
      pp: 0,
    });
    for (let cost = 0; cost <= 2000; cost += 17) {
      const w = { cp: 3, sp: 7, gp: 11, pp: 2 },
        n = spendCraftCopper(w, cost);
      expect(walletCopper(n!)).toBe(walletCopper(w) - cost);
    }
    expect(spendCraftCopper(wallet, -1)).toBeNull();
    expect(spendCraftCopper({ cp: 0, sp: 0, gp: 0, pp: 0 }, 1)).toBeNull();
    expect(standardMagicCraftCosts(fixture("scroll", 1250).extension.dnd35CraftRecipe)).toEqual({
      copper: 625,
      experience: 1,
      days: 1,
    });
    expect(standardMagicCraftCosts({})).toBeNull();
    expect(equipmentEnchantPrice("weapon", 1, 2)).toBe(1800000);
    expect(equipmentEnchantPrice("armor", 1, 0)).toBe(100000);
    expect(equipmentEnchantPrice("weapon", 0, 1)).toBeNull();
    expect(equipmentEnchantPrice("shield", 5, 6)).toBeNull();
    expect(mundaneCraftCosts(30000, "weapon")).toEqual({
      materialsCopper: 10000,
      replacementCopper: 5000,
      repairCopper: 6000,
      masterwork: { priceCopper: 30000, materialsCopper: 10000, difficulty: 20 },
    });
    expect(mundaneCraftCosts(15000, "armor")?.masterwork?.priceCopper).toBe(15000);
    expect(mundaneCraftCosts(100)?.masterwork).toBeNull();
    expect(mundaneCraftCosts(0)).toBeNull();
  });
});

it("pays mundane materials once and repairs a ruined material budget before resuming", async () => {
  const { advanceMundaneCraft, mundaneCraftDifficulty } =
    await import("@/shared/rules-engine/dnd35-crafting");
  const base = sheet();
  const craftSheet = {
    ...base,
    abilityScores: { ...base.abilityScores, int: 10 },
    skillRankHalves: [{ skillId: "craft-woodworking", halves: 8 }],
    details: {
      ...base.details,
      skillRulesMode: "core-class",
      advancement: { classLevels: [{ classId: "rogue", level: 1 }] },
    },
  };
  const e = {
    ...fixture(),
    kind: "equipment",
    data: { price: { amount: 3, denomination: "gp" } },
    extension: {},
  };
  const c = {
    ...cmd,
    mundane: {
      skillId: "craft-woodworking",
      period: "day" as const,
      toolQuality: "ordinary" as const,
      take10: false,
      difficulty: 15,
    },
  };
  expect(mundaneCraftDifficulty(e, c.mundane.skillId)).toBeNull();
  expect(mundaneCraftDifficulty(e, c.mundane.skillId, 15)).toBe(15);
  const fail = advanceMundaneCraft(craftSheet, e, c, wallet, () => 1);
  expect(fail).toMatchObject({
    quantity: 0,
    copperSpent: 100,
    materialsRuined: true,
    progressCopper: 0,
  });
  expect(fail?.sheet.details?.mundaneCraftProjects).toMatchObject([{ materialsOwed: 50 }]);
  const work = { ...c, stage: "work" as const, projectId: op, workDay: 2 };
  expect(
    advanceMundaneCraft(fail?.sheet, e, { ...work, workDay: 1 }, fail!.wallet, () => 20),
  ).toBeNull();
  const good = advanceMundaneCraft(fail?.sheet, e, work, fail!.wallet, () => 20);
  expect(good).toMatchObject({
    quantity: 1,
    copperSpent: 50,
    materialsRuined: false,
    progressCopper: 300,
  });
  expect(advanceMundaneCraft(good?.sheet, e, work, good!.wallet, () => 20)).toBeNull();
  expect(advanceMundaneCraft(craftSheet, e, c, { ...wallet, gp: 0 }, () => 20)).toBeNull();
  expect(
    advanceMundaneCraft(
      craftSheet,
      e,
      { ...c, mundane: { ...c.mundane, skillId: "craft" } },
      wallet,
      () => 20,
    ),
  ).toBeNull();
  expect(
    advanceMundaneCraft(
      craftSheet,
      e,
      { ...c, mundane: { ...c.mundane, period: "week" }, workDay: 1 },
      wallet,
      () => 20,
    ),
  ).toBeNull();
  const cancel = advanceMundaneCraft(
    fail?.sheet,
    e,
    { ...work, stage: "cancel" },
    fail!.wallet,
    () => 20,
  );
  expect(cancel).toMatchObject({
    quantity: 0,
    copperSpent: 0,
    sheet: { details: { mundaneCraftProjects: [] } },
  });
  const weapon = {
    ...e,
    kind: "weapon",
    data: {
      ...e.data,
      damage: [{ dice: { count: 1, sides: 6 }, damageType: "slashing" }],
      category: "martial-weapons",
    },
  };
  expect(mundaneCraftDifficulty(weapon, "craft-weaponsmithing")).toBe(15);
  expect(mundaneCraftDifficulty(weapon, "craft-woodworking")).toBeNull();
  const armor = { ...e, kind: "armor", data: { ...e.data, armorBonus: 4 } };
  expect(mundaneCraftDifficulty(armor, "craft-armorsmithing")).toBe(14);
  expect(mundaneCraftDifficulty(armor, "craft-woodworking")).toBeNull();
  expect(mundaneCraftDifficulty({ ...e, id: "srd35-equipment-acid" }, "craft-alchemy")).toBe(15);
  expect(
    mundaneCraftDifficulty({ ...e, id: "srd35-equipment-acid" }, "craft-woodworking", 5),
  ).toBeNull();
});

it("prices added magical properties by the difference, not full item value", async () => {
  const { quoteClassicEnchantment } = await import("@/shared/rules-engine/dnd35-crafting");
  const q = {
    family: "weapon",
    currentEnhancement: 1,
    currentEquivalent: 0,
    desiredEnhancement: 2,
    desiredEquivalent: 1,
  };
  expect(quoteClassicEnchantment(q)).toEqual({
    baseCopper: 1600000,
    copper: 800000,
    experience: 640,
    days: 16,
    minimumCasterLevel: 6,
    resultingPriceCopper: 1800000,
  });
  expect(quoteClassicEnchantment({ ...q, desiredEnhancement: 0 })).toBeNull();
  expect(quoteClassicEnchantment({ ...q, currentEnhancement: 0, currentEquivalent: 1 })).toBeNull();
  expect(quoteClassicEnchantment({ ...q, desiredEquivalent: 9 })).toBeNull();
  expect(quoteClassicEnchantment({ ...q, desiredEnhancement: 1, desiredEquivalent: 0 })).toBeNull();
  expect(quoteClassicEnchantment({ ...q, currentFlatCopper: 100 })).toBeNull();
});

it("upgrades owned masterwork equipment by charging only the enchantment difference", () => {
  const base = fixture("weapon");
  const ref = { kind: "weapon", id: "srd35-weapon-fixture", revision: 1, ruleset: pin };
  const enhanced = (rank: number) => ({
    ...base,
    id: "enhanced-" + rank,
    data: {
      ...base.data,
      baseItem: ref,
      price: { amount: 200000 * rank * rank + 30100, denomination: "cp" },
    },
    extension: {
      enhancement: rank,
      dnd35CraftRecipe: {
        family: "weapon",
        basePriceCopper: 200000 * rank * rank,
        mundaneCostCopper: 30100,
        minimumCasterLevel: 3 * rank,
        prerequisites: [],
      },
    },
  });
  const master = {
    ...base,
    id: "srd35-masterwork-weapon-fixture",
    kind: "weapon",
    data: {
      damage: [{ dice: { count: 1, sides: 6 }, damageType: "slashing" }],
      price: { amount: 30100, denomination: "cp" },
    },
    extension: { dnd35Masterwork: { basePriceCopper: 100, componentPriceCopper: 30000 } },
  };
  const q = { ...cmd, itemId: "enhanced-1", upgradeEntryId: "owned" };
  const owned = { id: "owned", definition: master };
  const start = advanceMagicCraft(sheet("weapon"), enhanced(1), q, wallet, owned);
  expect(start).toMatchObject({ copperSpent: 100000, experienceSpent: 80, days: 2, quantity: 0 });
  const work = { ...q, stage: "work" as const, workDay: 2, projectId: op };
  expect(advanceMagicCraft(start?.sheet, enhanced(1), work, start!.wallet, owned)).toMatchObject({
    quantity: 1,
    copperSpent: 0,
  });
  expect(
    advanceMagicCraft(
      start?.sheet,
      enhanced(1),
      { ...work, upgradeEntryId: undefined },
      start!.wallet,
    ),
  ).toBeNull();
  expect(advanceMagicCraft(sheet("weapon"), enhanced(1), q, wallet)).toBeNull();
  expect(
    advanceMagicCraft(sheet("weapon"), enhanced(1), q, wallet, { ...owned, id: "wrong" }),
  ).toBeNull();
  expect(
    advanceMagicCraft(sheet("weapon"), enhanced(1), q, wallet, {
      ...owned,
      definition: enhanced(2),
    }),
  ).toBeNull();
  const plusTwo = advanceMagicCraft(
    sheet("weapon"),
    enhanced(2),
    { ...q, itemId: "enhanced-2" },
    wallet,
    { id: "owned", definition: enhanced(1) },
  );
  expect(plusTwo).toMatchObject({
    copperSpent: 300000,
    experienceSpent: 240,
    days: 6,
    quantity: 0,
  });
  const cancelled = advanceMagicCraft(
    start?.sheet,
    enhanced(1),
    { ...work, stage: "cancel" },
    start!.wallet,
  );
  expect(cancelled).toMatchObject({ quantity: 0, copperSpent: 0 });
});

it("charges fixed material and XP components separately from magical supplies", () => {
  const e = fixture("scroll", 2500);
  const s = {
    ...e,
    data: { ...e.data, price: { amount: 15000, denomination: "cp" } },
    extension: {
      dnd35CraftRecipe: {
        ...e.extension.dnd35CraftRecipe,
        extraMaterialCopper: 10000,
        extraExperience: 5,
      },
    },
  };
  expect(standardMagicCraftCosts(s.extension.dnd35CraftRecipe)).toEqual({
    copper: 11250,
    experience: 6,
    days: 1,
  });
  expect(advanceMagicCraft(sheet("scroll"), s, cmd, wallet)).toMatchObject({
    copperSpent: 11250,
    experienceSpent: 6,
    quantity: 1,
  });
});

it("adds repeated wondrous powers to the same owned item and charges each application", async () => {
  const { dnd35Rules } = await import("@/shared/rules-engine/dnd35");
  const base = fixture("wondrous", 100000);
  const source = { ...base, id: "srd35-wondrous-cloak-of-resistance-plus-1" };
  const owned = { id: "owned", definition: { ...base, id: "host" } };
  const start = { ...cmd, itemId: source.id, upgradeEntryId: "owned", addEnchantment: true };
  let character = {
    ...sheet("wondrous"),
    experience: 1000000,
    details: {
      ...sheet("wondrous").details,
      combat: { savingThrows: { fortitude: { base: 2 }, reflex: { base: 2 }, will: { base: 2 } } },
      spellcasting: [
        {
          ...sheet("wondrous").details.spellcasting[0],
          slots: [{ level: 1, base: 100 }],
          spells: [{ spellId: "fixture-spell", level: 1, known: true, prepared: 100 }],
        },
      ],
    },
  };
  let purse = { ...wallet, gp: 100000 };
  for (let repeat = 0; repeat < 21; repeat++) {
    const operationId = "10000000-0000-4000-8000-" + String(repeat + 1).padStart(12, "0");
    const begin = advanceMagicCraft(
      character,
      source,
      { ...start, operationId, workDay: 2 * repeat + 1 },
      purse,
      owned,
    );
    expect(begin).toMatchObject({
      copperSpent: 75000,
      experienceSpent: 60,
      days: 2,
      quantity: 0,
      enchantmentApplied: false,
    });
    const end = advanceMagicCraft(
      begin?.sheet,
      source,
      { ...start, stage: "work", workDay: 2 * repeat + 2, projectId: operationId },
      begin!.wallet,
      owned,
    );
    expect(end).toMatchObject({ quantity: 0, enchantmentApplied: true, copperSpent: 0 });
    character = end!.sheet as typeof character;
    purse = end!.wallet;
  }
  expect(
    (character.details as { wondrousEnchantments?: unknown[] }).wondrousEnchantments,
  ).toHaveLength(21);
  expect(purse.gp).toBe(84250);
  const equipped = {
    ...character,
    details: {
      ...character.details,
      equipment: { equipped: [{ slot: "body", inventoryEntryId: "owned" }] },
    },
  };
  const stats = dnd35Rules.evaluate(equipped)?.statistics;
  expect(stats?.find((s) => s.key === "save.fortitude")?.value).toBe(3);
  expect(
    dnd35Rules.evaluate(character)?.statistics.find((s) => s.key === "save.fortitude")?.value,
  ).toBe(2);
  expect(advanceMagicCraft(equipped, source, { ...start, workDay: 43 }, purse, owned)).toBeNull();
  expect(
    advanceMagicCraft(character, source, { ...start, workDay: 43 }, purse, {
      ...owned,
      definition: {
        ...owned.definition,
        data: { ...owned.definition.data, artifactRank: "major" },
      },
    }),
  ).toBeNull();
  expect(
    advanceMagicCraft(
      character,
      { ...source, id: "unreviewed" },
      { ...start, itemId: "unreviewed", workDay: 43 },
      purse,
      owned,
    ),
  ).toBeNull();
  expect(
    advanceMagicCraft(
      character,
      source,
      { ...start, upgradeEntryId: undefined, workDay: 43 },
      purse,
    ),
  ).toBeNull();
});
