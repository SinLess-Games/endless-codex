import { describe, expect, it } from "vitest";
import {
  CampaignSystem,
  characterSheetSchema,
  newBuiltInSheet,
} from "@/shared/schemas/campaign-persistence";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { createRulesEngine, statistic } from "@/shared/rules-engine/engine";

const classic = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
const remaster = {
  system: CampaignSystem.Pathfinder2eRemaster,
  rulesetVersion: 1,
  sheetVersion: 1,
};

describe("versioned rules engine", () => {
  it("dispatches exact pins and rejects missing or duplicate plugins", () => {
    const sheet = newBuiltInSheet(CampaignSystem.Dnd35);
    const plugin = {
      pin: classic,
      evaluate: () => ({
        statistics: [statistic("fixture", { base: 1, bonus: 2 })],
        limitations: [],
      }),
    };
    expect(createRulesEngine([plugin]).evaluate(classic, sheet)?.statistics[0]?.value).toBe(3);
    const custom = { system: "test-plugin", rulesetVersion: 7, sheetVersion: 2 };
    const generic = createRulesEngine([
      {
        pin: custom,
        evaluate: () => ({ statistics: [statistic("custom", { value: 9 })], limitations: [] }),
      },
    ]);
    expect(
      generic.evaluate(custom, { system: "test-plugin", sheetVersion: 2, customField: 123 })
        ?.statistics[0]?.value,
    ).toBe(9);
    expect(generic.evaluate(custom, null)).toBeNull();
    expect(generic.evaluate(custom, "bad")).toBeNull();
    expect(generic.evaluate(custom, {})).toBeNull();
    expect(generic.evaluate(custom, { system: "test-plugin" })).toBeNull();
    expect(
      campaignRulesEngine.evaluate(classic, { system: classic.system, sheetVersion: 1 }),
    ).toBeNull();
    expect(
      campaignRulesEngine.evaluate(remaster, { system: remaster.system, sheetVersion: 1 }),
    ).toBeNull();

    expect(() => createRulesEngine([plugin, plugin])).toThrow("Duplicate");
    expect(campaignRulesEngine.evaluate({ ...classic, rulesetVersion: 2 }, sheet)).toBeNull();
    expect(campaignRulesEngine.evaluate({ ...classic, sheetVersion: 2 }, sheet)).toBeNull();
    expect(campaignRulesEngine.evaluate(remaster, sheet)).toBeNull();
    expect(campaignRulesEngine.evaluate(classic, sheet)?.limitations).toBeTruthy();
    expect(
      campaignRulesEngine.evaluate(remaster, newBuiltInSheet(CampaignSystem.Pathfinder2eRemaster))
        ?.statistics,
    ).toHaveLength(6);
  });
  it("derives D&D 3.5 values with components and no mutation", () => {
    const sheet = characterSheetSchema.parse({
      ...newBuiltInSheet(CampaignSystem.Dnd35),
      abilityScores: { str: 16, dex: 13, con: 14, int: 9, wis: 10, cha: 8 },
      skillRankHalves: [
        { skillId: "climb", halves: 5 },
        { skillId: "unknown", halves: 3 },
      ],
      details: {
        identity: { size: "small" },
        abilities: { temporary: { str: 2 }, damage: { dex: 2 } },
        combat: {
          armorClass: { armor: 4, shield: 2, natural: 1, deflection: 1, dodge: 1 },
          savingThrows: {
            fortitude: { base: 3, resistance: 1 },
            reflex: { base: 1 },
            will: { base: 0 },
          },
          initiative: { miscellaneous: 2 },
          baseAttackBonus: 3,
        },
        skills: {
          modifiers: [
            { skillId: "climb", ability: "str", armorCheckPenalty: -2, miscellaneous: 1 },
          ],
        },
      },
    });
    const before = JSON.stringify(sheet);
    const view = campaignRulesEngine.evaluate(classic, sheet);
    const vals = Object.fromEntries(view?.statistics.map((s) => [s.key, s.value]) ?? []);
    expect(vals).toMatchObject({
      "ability.str.modifier": 4,
      "ability.dex.modifier": 0,
      "ability.int.modifier": -1,
      "armorClass.normal": 20,
      "armorClass.touch": 13,
      "armorClass.flatFooted": 19,
      "save.fortitude": 6,
      "save.reflex": 1,
      "save.will": 0,
      initiative: 2,
      "attack.melee": 8,
      "attack.ranged": 4,
      "skill.climb": 5,
    });
    expect(vals).not.toHaveProperty("skill.unknown");
    expect(JSON.stringify(sheet)).toBe(before);
    for (const s of view?.statistics ?? [])
      expect(s.value).toBe(s.components.reduce((a, c) => a + c.value, 0));
  });
  it("honors explicit defense and save overrides and rejects unsupported plugin input", () => {
    const sheet = characterSheetSchema.parse({
      ...newBuiltInSheet(CampaignSystem.Dnd35),
      details: {
        identity: { size: "large" },
        abilities: { inherent: { dex: -4 }, drain: { str: 1 } },
        combat: {
          armorClass: {
            dexterity: -1,
            size: -1,
            touchOverride: 9,
            flatFootedOverride: 12,
            miscellaneous: 1,
            temporary: 2,
          },
          savingThrows: {
            fortitude: {
              base: 2,
              ability: 1,
              racial: 1,
              equipment: 2,
              resistance: 1,
              temporary: -1,
              miscellaneous: 1,
            },
          },
          initiative: {
            base: 1,
            ability: 2,
            racial: 1,
            equipment: 1,
            resistance: 1,
            temporary: 1,
            miscellaneous: 1,
          },
          baseAttackBonus: 2,
          grappleModifier: 5,
          meleeMisc: 1,
          rangedMisc: -1,
        },
      },
    });
    const result = campaignRulesEngine.evaluate(classic, sheet);
    const vals = Object.fromEntries(result?.statistics.map((s) => [s.key, s.value]) ?? []);
    expect(vals).toMatchObject({
      "armorClass.touch": 9,
      "armorClass.flatFooted": 12,
      "save.fortitude": 7,
      initiative: 8,
      "attack.grapple": 5,
    });
    const plugin = { pin: classic, evaluate: () => null };
    expect(createRulesEngine([plugin]).evaluate(classic, sheet)).toBeNull();
  });
});
