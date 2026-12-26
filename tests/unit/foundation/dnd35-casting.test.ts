import { describe, expect, it } from "vitest";
import {
  CampaignSystem,
  characterSheetSchema,
  newBuiltInSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicCastingProfile, validateClassicCasting } from "@/shared/rules-engine/dnd35-casting";
import { campaignSpellEngine, classicSpells } from "@/shared/rules-engine/spell-engine";
const pin = classicSpells.pin;
describe("core arcane and divine class casting", () => {
  it("uses reviewed class progression for all seven core casters and high ability bonus slots", () => {
    const classes = [
      ["wizard", "arcane", "int", "prepared"],
      ["sorcerer", "arcane", "cha", "spontaneous"],
      ["bard", "arcane", "cha", "spontaneous"],
      ["cleric", "divine", "wis", "prepared"],
      ["druid", "divine", "wis", "prepared"],
      ["paladin", "divine", "wis", "prepared"],
      ["ranger", "divine", "wis", "prepared"],
    ];
    for (const [id, tradition, ability, mode] of classes) {
      expect(classicCastingProfile(id, 20, 18)).toMatchObject({ tradition, ability, mode });
      const p = classicCastingProfile(id, 20, 18);
      expect(p?.slots.slice(-1)[0]?.level).toBe(
        id === "bard" ? 6 : ["ranger", "paladin"].includes(id) ? 4 : 9,
      );
    }
    expect(classicCastingProfile("wizard", 1, 18)?.slots).toEqual([
      { level: 0, base: 3, bonus: 0, domain: 0 },
      { level: 1, base: 1, bonus: 1, domain: 0 },
    ]);
    expect(classicCastingProfile("cleric", 3, 18)?.slots.slice(-1)[0]).toEqual({
      level: 2,
      base: 1,
      bonus: 1,
      domain: 1,
    });
    expect(classicCastingProfile("ranger", 3, 18)).toMatchObject({ casterLevel: 0, slots: [] });
    expect(classicCastingProfile("paladin", 4, 18)).toMatchObject({
      casterLevel: 2,
      slots: [{ level: 1, base: 0, bonus: 1, domain: 0 }],
    });
    expect(classicCastingProfile("bard", 2, 11)?.slots.slice(-1)[0]).toMatchObject({
      level: 1,
      base: 0,
      bonus: 0,
    });
    expect(classicCastingProfile("sorcerer", 4, 20)?.slots.slice(-1)[0]).toMatchObject({
      level: 2,
      base: 3,
      bonus: 1,
    });
    expect(classicCastingProfile("wizard", 20, 22)?.slots[1].bonus).toBe(2);
    for (const id of ["constructor", "custom"]) expect(classicCastingProfile(id, 1, 18)).toBeNull();
    for (const level of [0, 21, 1.5]) expect(classicCastingProfile("wizard", level, 18)).toBeNull();
    expect(classicCastingProfile("wizard", 1, -1)).toBeNull();
  });
  it("enforces a matching caster class, ability, level, tradition, and daily slot cap before resolution", () => {
    const spell = {
      schemaVersion: 1,
      kind: "spell",
      id: "fixture-heal",
      revision: 1,
      ruleset: pin,
      name: "Fixture healing",
      metadata: {
        visibility: "catalog",
        tags: [],
        source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
      },
      data: {
        level: 1,
        traditions: ["divine"],
        castingTime: "standard",
        range: "touch",
        duration: "instantaneous",
        savingThrow: "none",
      },
      extension: {
        dnd35Cast: { kind: "heal-living", count: 1, sides: 8, modifier: 0, casterLevelCap: 5 },
      },
    };
    const source = {
      sourceId: "cleric",
      tradition: "divine" as const,
      ability: "wis" as const,
      castingMode: "prepared" as const,
      casterLevel: 3,
      slots: [{ level: 1, base: 2, bonus: 1 }],
      spells: [{ spellId: spell.id, level: 1, prepared: 1 }],
    };
    const sheet = characterSheetSchema.parse({
      ...newBuiltInSheet(CampaignSystem.Dnd35),
      abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
      details: {
        spellRulesMode: "core-class",
        advancement: { classLevels: [{ classId: "cleric", level: 3 }] },
        identity: { creatureTypeId: "humanoid" },
        combat: { hitPoints: { current: 5, maximum: 20 } },
        spellcasting: [source],
      },
    });
    if (sheet.system !== CampaignSystem.Dnd35) throw Error("wrong fixture");
    const cast = (newSource: object) =>
      campaignSpellEngine.cast(
        pin,
        {
          caster: { ...sheet, details: { ...sheet.details, spellcasting: [newSource] } },
          target: sheet,
          definition: spell,
          sourceId: "cleric",
          spellId: spell.id,
          spellRevision: 1,
          level: 1,
          self: false,
        },
        () => 4,
      );
    expect(cast(source)?.healing).toBe(7);
    for (const change of [
      { ability: "cha" },
      { tradition: "arcane" },
      { castingMode: "spontaneous" },
      { casterLevel: 5 },
      { slots: [{ level: 1, base: 3 }] },
      { slots: [{ level: 1, base: 2, bonus: 2 }] },
      { slots: [{ level: 1, base: 2, domain: 2 }] },
      { slots: [] },
    ])
      expect(cast({ ...source, ...change })).toBeNull();
    expect(validateClassicCasting(sheet, source, 3)).toBe(false);
    expect(validateClassicCasting(sheet, { ...source, sourceId: "wizard" }, 1)).toBe(false);
    expect(
      validateClassicCasting(
        { ...sheet, details: { ...sheet.details, spellRulesMode: "recorded" } },
        source,
        1,
      ),
    ).toBe(true);
    expect(
      validateClassicCasting(
        { ...sheet, details: { ...sheet.details, abilities: { temporary: { wis: 8 } } } },
        { ...source, slots: [{ level: 1, bonus: 2 }] },
        1,
      ),
    ).toBe(false);
    expect(
      validateClassicCasting(
        { ...sheet, details: { ...sheet.details, advancement: { classLevels: [] } } },
        source,
        1,
      ),
    ).toBe(false);
  });
});

it("resolves single-target somatic arcane failure once and still spends a slot; divine and non-somatic do not roll failure", () => {
  const source = {
    sourceId: "wizard",
    tradition: "arcane",
    ability: "int",
    castingMode: "prepared",
    casterLevel: 1,
    arcaneSpellFailurePercent: 25,
    slots: [{ level: 1, base: 1 }],
    spells: [{ spellId: "fixture", level: 1, prepared: 1 }],
  };
  const caster = {
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    abilityScores: { str: 10, dex: 10, con: 10, int: 14, wis: 14, cha: 10 },
    details: {
      spellRulesMode: "core-class",
      advancement: { classLevels: [{ classId: "wizard", level: 1 }] },
      identity: { creatureTypeId: "humanoid" },
      combat: { hitPoints: { current: 10, maximum: 10 } },
      spellcasting: [source],
    },
  };
  const target = {
    ...caster,
    details: {
      identity: { creatureTypeId: "humanoid" },
      combat: { hitPoints: { current: 10, maximum: 10 } },
    },
  };
  const definition = {
    schemaVersion: 1,
    kind: "spell",
    id: "fixture",
    revision: 1,
    ruleset: pin,
    name: "Fixture",
    metadata: {
      visibility: "catalog",
      tags: [],
      source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
    },
    data: {
      level: 1,
      traditions: ["arcane", "divine"],
      components: ["somatic"],
      targeting: { mode: "creature" },
      persistence: { mode: "instantaneous" },
      resolution: {
        effects: [{ kind: "damage", damageType: "fire", amount: { kind: "fixed", value: 3 } }],
      },
    },
  };
  const input = {
    caster,
    target,
    definition,
    sourceId: "wizard",
    spellId: "fixture",
    spellRevision: 1,
    level: 1,
    self: false,
  };
  const rolls: number[] = [];
  const failure = campaignSpellEngine.cast(pin, input, (sides) => {
    rolls.push(sides);
    return 25;
  });
  expect(failure).toMatchObject({
    arcaneFailure: { roll: 25, chance: 25, failed: true },
    slotsUsed: 1,
    damage: 0,
    remainingHp: 10,
  });
  expect(rolls).toEqual([100]);
  expect(campaignSpellEngine.cast(pin, input, () => 26)).toMatchObject({
    arcaneFailure: { failed: false },
    damage: 3,
  });
  expect(campaignSpellEngine.cast(pin, { ...input, areaTargetCount: 2 }, () => 25)).toBeNull();
  expect(
    campaignSpellEngine.cast(
      pin,
      {
        ...input,
        definition: { ...definition, data: { ...definition.data, components: ["verbal"] } },
      },
      () => {
        throw Error("unexpected roll");
      },
    ),
  ).toMatchObject({ damage: 3 });
  const divine = {
    ...caster,
    details: {
      ...caster.details,
      advancement: { classLevels: [{ classId: "cleric", level: 1 }] },
      spellcasting: [{ ...source, sourceId: "cleric", tradition: "divine", ability: "wis" }],
    },
  };
  expect(
    campaignSpellEngine.cast(pin, { ...input, caster: divine, sourceId: "cleric" }, () => {
      throw Error("unexpected roll");
    }),
  ).toMatchObject({ damage: 3 });
});

it("keeps a cleric's domain slot separate, requires the selected domain list and spends it only once", () => {
  const definition = {
    schemaVersion: 1,
    kind: "spell",
    id: "domain-fixture",
    revision: 1,
    ruleset: pin,
    name: "Domain fixture",
    metadata: {
      visibility: "catalog",
      tags: [],
      source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
    },
    data: {
      level: 1,
      traditions: ["divine"],
      spellLists: [{ source: { kind: "domain", id: "fire", revision: 1, ruleset: pin }, level: 1 }],
      targeting: { mode: "creature" },
      persistence: { mode: "instantaneous" },
      resolution: {
        effects: [{ kind: "damage", damageType: "fire", amount: { kind: "fixed", value: 3 } }],
      },
    },
  };
  const source = {
    sourceId: "cleric",
    tradition: "divine",
    ability: "wis",
    castingMode: "prepared",
    casterLevel: 1,
    domains: ["fire", "good"],
    slots: [{ level: 1, base: 1, domain: 1, used: 1 }],
    spells: [{ spellId: "domain-fixture", level: 1, domainId: "fire", prepared: 1 }],
  };
  const caster = {
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
    details: {
      spellRulesMode: "core-class",
      advancement: { classLevels: [{ classId: "cleric", level: 1 }] },
      identity: { creatureTypeId: "humanoid" },
      combat: { hitPoints: { current: 10, maximum: 10 } },
      spellcasting: [source],
    },
  };
  const input = {
    caster,
    target: caster,
    definition,
    sourceId: "cleric",
    spellId: "domain-fixture",
    spellRevision: 1,
    level: 1,
    self: false,
  };
  const result = campaignSpellEngine.cast(pin, input, () => 1);
  expect(result).toMatchObject({
    domainSlotUsed: true,
    slotsUsed: 1,
    damage: 3,
    casterSheet: { details: { spellcasting: [{ slots: [{ used: 1, domainUsed: 1 }] }] } },
  });
  expect(
    campaignSpellEngine.cast(pin, { ...input, caster: result?.casterSheet }, () => 1),
  ).toBeNull();
  for (const change of [
    { domains: ["good"] },
    { slots: [{ level: 1, base: 1, domain: 0 }] },
    { spells: [{ spellId: "domain-fixture", level: 1, prepared: 1 }] },
  ])
    expect(
      campaignSpellEngine.cast(
        pin,
        {
          ...input,
          caster: {
            ...caster,
            details: { ...caster.details, spellcasting: [{ ...source, ...change }] },
          },
        },
        () => 1,
      ),
    ).toBeNull();
});
