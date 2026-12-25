import { expect, it } from "vitest";
import {
  CampaignSystem,
  characterSheetSchema,
  newBuiltInSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicMetamagic } from "@/shared/rules-engine/dnd35-metamagic";
import { prepareClassicSpells } from "@/shared/rules-engine/dnd35-preparation";
import { campaignSpellEngine, classicSpells } from "@/shared/rules-engine/spell-engine";
const pin = classicSpells.pin;
const definition = (id: string, cls = "wizard", level = 1, kind = "damage") => ({
  schemaVersion: 1,
  kind: "spell",
  id,
  revision: 1,
  ruleset: pin,
  name: "Fixture " + id,
  metadata: {
    visibility: "catalog",
    tags: [],
    source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
  },
  data: {
    level,
    traditions: [cls === "wizard" ? "arcane" : "divine"],
    components: ["somatic"],
    spellLists: [{ source: { kind: "class", id: cls, revision: 1, ruleset: pin }, level }],
    targeting: { mode: "creature" },
    persistence: { mode: "instantaneous" },
    resolution: {
      effects: [
        {
          kind,
          ...(kind === "damage" ? { damageType: "fire" } : {}),
          amount: { kind: "dice", dice: { count: 1, sides: 6 } },
        },
      ],
    },
  },
});
function caster(cls = "wizard") {
  const wizard = cls === "wizard";
  const x = characterSheetSchema.parse({
    ...newBuiltInSheet(CampaignSystem.Dnd35),
    abilityScores: { str: 10, dex: 10, con: 10, int: 18, wis: 18, cha: 10 },
    details: {
      spellRulesMode: "core-class",
      advancement: { classLevels: [{ classId: cls, level: 9 }] },
      identity: { creatureTypeId: "humanoid" },
      combat: { hitPoints: { current: 10, maximum: 30 } },
      feats: [
        "empower-spell",
        "maximize-spell",
        "still-spell",
        "silent-spell",
        "extend-spell",
        "heighten-spell",
      ].map((featId) => ({ featId })),
      spellcasting: [
        {
          sourceId: cls,
          tradition: wizard ? "arcane" : "divine",
          ability: wizard ? "int" : "wis",
          castingMode: "prepared",
          casterLevel: 9,
          ...(wizard ? {} : { conversion: "cure" }),
          slots: [],
          spells: [{ spellId: "fixture", level: 1, known: true }],
        },
      ],
    },
  });
  if (x.system !== CampaignSystem.Dnd35) throw Error("fixture");
  return x;
}
const request = {
  characterId: "fixture",
  sourceId: "wizard",
  expectedRevision: 1,
  day: 1,
  restOrPrayerConfirmed: true,
  preparations: [
    { spellId: "fixture", level: 1, slotLevel: 3, count: 1, metamagicFeatIds: ["empower-spell"] },
  ],
};
it("derives metamagic costs, rejects unknown and unowned feats, and handles Heighten", () => {
  const s = caster();
  expect(classicMetamagic(s, 1, 3, ["srd35-feat-empower-spell"])).toMatchObject({
    empower: true,
    effectiveLevel: 1,
  });
  expect(classicMetamagic(s, 1, 4, ["heighten-spell", "still-spell"])).toMatchObject({
    effectiveLevel: 3,
    still: true,
  });
  for (const ids of [["empower-spell", "empower-spell"], ["quicken-spell"], ["constructor"]])
    expect(classicMetamagic(s, 1, 9, ids)).toBeNull();
  expect(classicMetamagic(s, 1, 2, ["empower-spell"])).toBeNull();
  expect(classicMetamagic(s, 2, 2, ["heighten-spell"])).toBeNull();
  expect(classicMetamagic(s, 3, 2, [])).toBeNull();
});
it("prepares only known wizard spells and class-legal ranks, derives slots, refuses same day and capacity overflow", () => {
  const s = caster(),
    def = definition("fixture");
  const prepared = prepareClassicSpells(s, request, [def]);
  expect(prepared).toMatchObject({
    details: {
      spellcasting: [
        {
          lastPreparationDay: 1,
          spells: [{ spellId: "fixture", slotLevel: 3, prepared: 1, expended: 0, known: true }],
        },
      ],
    },
  });
  expect(prepareClassicSpells(prepared, request, [def])).toBeNull();
  for (const change of [{ count: 100 }, { spellId: "other" }, { level: 2 }, { slotLevel: 1 }])
    expect(
      prepareClassicSpells(
        s,
        { ...request, preparations: [{ ...request.preparations[0], ...change }] },
        [def],
      ),
    ).toBeNull();
  expect(prepareClassicSpells(s, { ...request, restOrPrayerConfirmed: false }, [def])).toBeNull();
  expect(
    prepareClassicSpells(
      s,
      { ...request, preparations: [...request.preparations, ...request.preparations] },
      [def],
    ),
  ).toBeNull();
  expect(prepareClassicSpells(s, request, [def, def])).toBeNull();
  const next = prepareClassicSpells(prepared, { ...request, day: 2, preparations: [] }, []);
  expect(next).toMatchObject({
    details: {
      spellcasting: [{ lastPreparationDay: 2, spells: [{ spellId: "fixture", known: true }] }],
    },
  });
});
it("casts empowered and maximized prepared spells from the correct higher slot and refuses repeat usage", () => {
  const s = caster(),
    def = definition("fixture");
  const input = {
    target: s,
    definition: def,
    sourceId: "wizard",
    spellId: "fixture",
    spellRevision: 1,
    level: 1,
    self: false,
  };
  const p = prepareClassicSpells(s, request, [def]);
  const result = campaignSpellEngine.cast(pin, { ...input, caster: p, slotLevel: 3 }, () => 4);
  expect(result).toMatchObject({ damage: 6, slotLevel: 3, slotsUsed: 1 });
  expect(
    campaignSpellEngine.cast(pin, { ...input, caster: result?.casterSheet, slotLevel: 3 }, () => 4),
  ).toBeNull();
  const max = prepareClassicSpells(
    s,
    {
      ...request,
      preparations: [
        { ...request.preparations[0], slotLevel: 4, metamagicFeatIds: ["maximize-spell"] },
      ],
    },
    [def],
  );
  expect(
    campaignSpellEngine.cast(pin, { ...input, caster: max, slotLevel: 4 }, () => {
      throw Error("unexpected die");
    }),
  ).toMatchObject({ damage: 6 });
});
it("substitutes a cleric cure spell without granting or spending the original twice", () => {
  const s = caster("cleric"),
    def = definition("fixture", "cleric", 1),
    heal = definition("cure-light-wounds", "cleric", 1, "healing");
  const p = prepareClassicSpells(
    s,
    {
      ...request,
      sourceId: "cleric",
      preparations: [{ spellId: "fixture", level: 1, slotLevel: 2, count: 1 }],
    },
    [def],
  );
  const input = {
    caster: p,
    target: s,
    definition: heal,
    sourceId: "cleric",
    spellId: heal.id,
    spellRevision: 1,
    level: 1,
    slotLevel: 2,
    conversionSpellId: "fixture",
    self: false,
  };
  const result = campaignSpellEngine.cast(pin, input, () => 4);
  expect(result).toMatchObject({
    healing: 4,
    slotLevel: 2,
    slotsUsed: 1,
    casterSheet: { details: { spellcasting: [{ spells: [{ spellId: "fixture", expended: 1 }] }] } },
  });
  expect(
    campaignSpellEngine.cast(pin, { ...input, caster: result?.casterSheet }, () => 4),
  ).toBeNull();
  expect(
    campaignSpellEngine.cast(pin, { ...input, conversionSpellId: "missing" }, () => 4),
  ).toBeNull();
});

it("still spell removes somatic failure and higher slots preserve ordinary save DC unless heightened", () => {
  const s = caster(),
    def = definition("fixture");
  const src = s.details!.spellcasting![0];
  src.arcaneSpellFailurePercent = 100;
  const p = prepareClassicSpells(
    s,
    {
      ...request,
      preparations: [
        { ...request.preparations[0], slotLevel: 2, metamagicFeatIds: ["still-spell"] },
      ],
    },
    [def],
  );
  const input = {
    caster: p,
    target: s,
    definition: def,
    sourceId: "wizard",
    spellId: "fixture",
    spellRevision: 1,
    level: 1,
    slotLevel: 2,
    self: false,
  };
  expect(
    campaignSpellEngine.cast(pin, input, (sides) => {
      expect(sides).toBe(6);
      return 4;
    }),
  ).toMatchObject({ damage: 4 });
  src.arcaneSpellFailurePercent = 0;
  const saveDef = {
    ...def,
    data: {
      ...def.data,
      resolution: {
        ...def.data.resolution,
        save: {
          statistic: "save.will",
          outcomes: [
            { degree: "success", result: "none" },
            { degree: "failure", result: "full" },
          ],
        },
      },
    },
  };
  const target = {
    ...s,
    details: {
      ...s.details,
      combat: { ...s.details?.combat, savingThrows: { will: { base: 0 } } },
    },
  };
  const heightened = prepareClassicSpells(
    s,
    {
      ...request,
      preparations: [
        { ...request.preparations[0], slotLevel: 3, metamagicFeatIds: ["heighten-spell"] },
      ],
    },
    [def],
  );
  expect(
    campaignSpellEngine.cast(
      pin,
      { ...input, caster: heightened, target, definition: saveDef, slotLevel: 3 },
      () => 1,
    ),
  ).toMatchObject({ save: { dc: 17 } });
});
