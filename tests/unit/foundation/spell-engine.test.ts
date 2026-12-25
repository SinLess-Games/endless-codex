import { describe, it, expect } from "vitest";
import { campaignSpellEngine, classicSpells } from "@/shared/rules-engine/spell-engine";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";
const base = newBuiltInSheet(CampaignSystem.Dnd35);
const pin = classicSpells.pin;
const def = {
  schemaVersion: 1,
  kind: "spell",
  id: "fixture-heal",
  revision: 1,
  ruleset: pin,
  name: "Original healing fixture",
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
  tradition: "divine",
  castingMode: "prepared",
  ability: "wis",
  casterLevel: 3,
  slots: [{ level: 1, base: 2, used: 0 }],
  spells: [{ spellId: def.id, level: 1, prepared: 1, expended: 0 }],
};
const caster = {
  ...base,
  abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
  details: {
    identity: { creatureTypeId: "humanoid" },
    combat: { hitPoints: { current: 8, maximum: 10 } },
    spellcasting: [source],
  },
};
const target = {
  ...base,
  details: {
    identity: { creatureTypeId: "humanoid" },
    combat: { hitPoints: { current: 10, maximum: 20, temporary: 3 } },
  },
};
const input = {
  caster,
  target,
  definition: def,
  sourceId: "cleric",
  spellId: def.id,
  spellRevision: 1,
  level: 1,
  self: false,
};
describe("edition-pinned healing spell engine", () => {
  it("consumes prepared slot and heals with capped server-owned rolls", () => {
    const result = campaignSpellEngine.cast(pin, input, () => 4);
    expect(result).toMatchObject({
      slotsUsed: 1,
      healing: 7,
      previousHp: 10,
      remainingHp: 17,
      casterSheet: {
        details: { spellcasting: [{ slots: [{ used: 1 }], spells: [{ expended: 1 }] }] },
      },
      targetSheet: { details: { combat: { hitPoints: { current: 17, temporary: 3 } } } },
    });
    expect(caster.details.spellcasting[0].slots[0].used).toBe(0);
  });
  it("handles spontaneous slots and self-healing without overwriting usage", () => {
    const spontaneous = {
      ...caster,
      details: {
        ...caster.details,
        spellcasting: [
          {
            ...source,
            castingMode: "spontaneous",
            spells: [{ spellId: def.id, level: 1, known: true }],
          },
        ],
      },
    };
    expect(
      campaignSpellEngine.cast(
        pin,
        { ...input, caster: spontaneous, target: spontaneous, self: true },
        () => 8,
      ),
    ).toMatchObject({
      healing: 2,
      remainingHp: 10,
      casterSheet: {
        details: {
          combat: { hitPoints: { current: 10 } },
          spellcasting: [{ slots: [{ used: 1 }] }],
        },
      },
    });
  });
  it("fails closed on exhausted or ambiguous slots, unsupported effects and invalid pins", () => {
    for (const change of [
      {
        caster: {
          ...caster,
          details: {
            ...caster.details,
            spellcasting: [{ ...source, slots: [{ level: 1, base: 2, used: 2 }] }],
          },
        },
      },
      {
        caster: {
          ...caster,
          details: {
            ...caster.details,
            spellcasting: [
              { ...source, spells: [{ spellId: def.id, level: 1, prepared: 1, expended: 1 }] },
            ],
          },
        },
      },
      { caster: { ...caster, details: { ...caster.details, spellcasting: [source, source] } } },
      {
        caster: {
          ...caster,
          details: { ...caster.details, spellcasting: [{ ...source, castingMode: "spontaneous" }] },
        },
      },
      { definition: { ...def, extension: { dnd35Cast: { kind: "unsupported" } } } },
      {
        target: {
          ...target,
          details: { ...target.details, identity: { creatureTypeId: "undead" } },
        },
      },
      { spellRevision: 2 },
      { sourceId: "missing" },
      { level: 2 },
    ])
      expect(campaignSpellEngine.cast(pin, { ...input, ...change }, () => 4)).toBeNull();
    expect(campaignSpellEngine.cast({ ...pin, rulesetVersion: 2 }, input, () => 4)).toBeNull();
    expect(campaignSpellEngine.cast(pin, input, () => 9)).toBeNull();
  });
});

describe("typed spell effect resolution", () => {
  const structured = (effect: object, save?: object, resistance = false) => ({
    ...def,
    extension: undefined,
    data: {
      level: 1,
      traditions: ["divine"],
      targeting: { mode: "creature" },
      persistence: { mode: "instantaneous" },
      resolution: { effects: [effect], ...(save ? { save } : {}), resistance },
    },
  });
  const targetWithSave = {
    ...target,
    details: {
      ...target.details,
      combat: {
        ...target.details.combat,
        savingThrows: { reflex: { base: 2 } },
        spellResistance: 12,
      },
    },
  };
  const damage = {
    kind: "damage",
    damageType: "fire",
    amount: { kind: "dice", dice: { count: 2, sides: 6 } },
  };
  const half = {
    statistic: "save.reflex",
    outcomes: [
      { degree: "success", result: "half" },
      { degree: "failure", result: "full" },
    ],
  };
  it("resolves saves, resistance and temporary HP atomically in the computed record", () => {
    const values = [12, 20, 6, 6];
    expect(
      campaignSpellEngine.cast(
        pin,
        { ...input, target: targetWithSave, definition: structured(damage, half, true) },
        () => values.shift()!,
      ),
    ).toMatchObject({
      damage: 6,
      temporaryAbsorbed: 3,
      remainingHp: 7,
      resistanceRoll: 12,
      resisted: false,
      save: { roll: 20, success: true },
    });
    expect(
      campaignSpellEngine.cast(
        pin,
        { ...input, target: targetWithSave, definition: structured(damage, half, true) },
        () => 1,
      ),
    ).toMatchObject({ damage: 0, resisted: true, remainingHp: 10, slotsUsed: 1 });
    expect(
      campaignSpellEngine.cast(
        pin,
        { ...input, target: targetWithSave, definition: structured(damage, half) },
        () => 1,
      ),
    ).toMatchObject({ damage: 2, temporaryAbsorbed: 2, save: { roll: 1, success: false } });
  });
  it("resolves ranged touch attacks and exact-type energy resistance", () => {
    const magic = {
      ...structured(damage),
      data: {
        ...structured(damage).data,
        resolution: { attack: "ranged-touch", effects: [damage], resistance: false },
      },
    };
    const rangedCaster = {
      ...caster,
      details: { ...caster.details, combat: { ...caster.details.combat, baseAttackBonus: 2 } },
    };
    const resistant = {
      ...target,
      details: {
        ...target.details,
        combat: {
          ...target.details.combat,
          armorClass: { armor: 8 },
          energyResistance: [{ typeId: "fire", amount: 2 }],
        },
      },
    };
    const rolls = [20, 1, 4, 4];
    expect(
      campaignSpellEngine.cast(
        pin,
        { ...input, caster: rangedCaster, target: resistant, definition: magic },
        () => rolls.shift()!,
      ),
    ).toMatchObject({
      attackRoll: 20,
      attackHit: true,
      damage: 6,
      temporaryAbsorbed: 3,
      remainingHp: 7,
    });
    expect(
      campaignSpellEngine.cast(
        pin,
        { ...input, caster: rangedCaster, target: resistant, definition: magic },
        () => 1,
      ),
    ).toMatchObject({ attackHit: false, damage: 0, remainingHp: 10 });
  });
  it("persists timed condition and temporary HP only inside an encounter", () => {
    const encounterId = "00000000-0000-4000-8000-000000000001";
    const original = {
      ...target,
      details: { ...target.details, combat: { hitPoints: { current: 10, maximum: 20 } } },
    };
    const condition = {
      kind: "condition",
      condition: { kind: "condition", id: "dazed", revision: 1, ruleset: pin },
      operation: "apply",
      duration: { value: 2, unit: "round" },
    };
    const timed = {
      ...structured(condition),
      data: { ...structured(condition).data, persistence: { mode: "timed" } },
    };
    expect(
      campaignSpellEngine.cast(pin, { ...input, target: original, definition: timed }, () => 4),
    ).toBeNull();
    expect(
      campaignSpellEngine.cast(
        pin,
        { ...input, target: original, definition: timed, encounterId, encounterRound: 2 },
        () => 4,
      ),
    ).toMatchObject({
      appliedConditions: ["dazed"],
      targetSheet: {
        details: {
          conditions: [
            { conditionId: "dazed", spellEncounterId: encounterId, spellExpiresRound: 4 },
          ],
        },
      },
    });
    const temporary = {
      ...timed,
      data: {
        ...timed.data,
        resolution: {
          effects: [
            {
              kind: "temporary-hit-points",
              amount: { kind: "fixed", value: 5 },
              duration: { value: 2, unit: "round" },
            },
          ],
        },
      },
    };
    expect(
      campaignSpellEngine.cast(
        pin,
        { ...input, target: original, definition: temporary, encounterId, encounterRound: 2 },
        () => 4,
      ),
    ).toMatchObject({
      temporaryGranted: 5,
      targetSheet: {
        details: {
          combat: {
            hitPoints: { temporary: 5 },
            temporarySpellHp: { encounterId, expiresRound: 4 },
          },
        },
      },
    });
  });
});
