import { describe, expect, it } from "vitest";
import {
  CampaignSystem,
  characterSheetSchema,
  newBuiltInSheet,
} from "@/shared/schemas/campaign-persistence";
import { dnd35CharacterDetailsSchema } from "@/shared/schemas/dnd35-character-details";

const details = {
  identity: { raceId: "human", alignment: "ng", size: "medium", languages: ["common"] },
  advancement: {
    classLevels: [
      { classId: "fighter", level: 3 },
      { classId: "wizard", level: 2 },
    ],
    racialHitDice: 0,
    levelAdjustment: 0,
  },
  abilities: { temporary: { str: 2 }, damage: { dex: 1 }, drain: { con: 1 } },
  combat: {
    hitPoints: { maximum: 26, current: 18, temporary: 2, nonlethal: 1 },
    armorClass: { armor: 4, shield: 2, dexterity: 2 },
    savingThrows: { fortitude: { base: 3 }, reflex: { base: 1 }, will: { base: 3 } },
    baseAttackBonus: 4,
    grappleModifier: 6,
    attacks: [
      {
        id: "sword",
        label: "Sword",
        mode: "melee",
        attackBonuses: [6],
        damage: "1d8+2",
        criticalThreatMinimum: 19,
        criticalMultiplier: 2,
      },
    ],
    speed: { land: 30 },
    damageReduction: ["5/magic"],
    spellResistance: 12,
  },
  skills: { modifiers: [{ skillId: "climb", classSkill: true, armorCheckPenalty: -2 }] },
  feats: [{ featId: "power-attack" }],
  features: [{ featureId: "familiar", category: "class" }],
  proficiencies: { weaponIds: ["martial"] },
  equipment: {
    equipped: [{ slot: "main-hand", inventoryEntryId: "fixture-item" }],
    carrying: { load: "light", carriedPounds: 25.5 },
  },
  spellcasting: [
    {
      sourceId: "wizard",
      tradition: "arcane",
      ability: "int",
      casterLevel: 2,
      slots: [{ level: 1, base: 2, used: 1 }],
      spells: [{ spellId: "fixture-spell", level: 1, prepared: 1 }],
    },
  ],
  psionics: {
    manifesterLevel: 2,
    maximumPowerPoints: 4,
    currentPowerPoints: 2,
    powers: [{ powerId: "fixture-power", level: 1 }],
  },
  epic: { epicAttackBonus: 1 },
  divine: { rank: 1 },
  conditions: [{ conditionId: "fatigued", roundsRemaining: 2 }],
  resources: [{ id: "fixture-use", maximum: 3, used: 1, reset: "day" }],
  companions: [{ kind: "familiar", name: "Fixture companion" }],
  notes: "Original player notes.",
};
describe("D&D 3.5 expanded character record", () => {
  it("round-trips structured fields and accepts the old pinned v1 shape", () => {
    const old = newBuiltInSheet(CampaignSystem.Dnd35);
    expect(characterSheetSchema.parse(old)).toEqual(old);
    const value = { ...old, details };
    expect(characterSheetSchema.parse(JSON.parse(JSON.stringify(value)))).toEqual(value);
    expect(dnd35CharacterDetailsSchema.parse(details)).toEqual(details);
  });
  it("rejects unrecognized fields, invalid ranges, mismatched editions and oversized records", () => {
    for (const patch of [
      { identity: { size: "gigantic" } },
      { combat: { hitPoints: { maximum: -1 } } },
      { combat: { attacks: [{ id: "x", label: "x", mode: "melee", criticalThreatMinimum: 1 }] } },
      { spellcasting: [{ sourceId: "wizard", tradition: "arcane", slots: [{ level: -1 }] }] },
      { equipment: { coinBalance: 100 } },
      { billing: { credits: 999 } },
    ])
      expect(dnd35CharacterDetailsSchema.safeParse(patch).success).toBe(false);
    const old = newBuiltInSheet(CampaignSystem.Dnd35);
    expect(
      characterSheetSchema.safeParse({
        ...newBuiltInSheet(CampaignSystem.Pathfinder2eRemaster),
        details,
      }).success,
    ).toBe(false);
    expect(
      characterSheetSchema.safeParse({
        ...old,
        details: {
          features: Array.from({ length: 128 }, (_, i) => ({
            featureId: "f" + i,
            category: "class",
            notes: "a".repeat(500),
          })),
        },
      }).success,
    ).toBe(false);
  });
});
