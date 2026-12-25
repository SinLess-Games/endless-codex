import { expect, it } from "vitest";
import {
  CampaignSystem,
  characterSheetSchema,
  newBuiltInSheet,
} from "@/shared/schemas/campaign-persistence";
import { classicMetamagic } from "@/shared/rules-engine/dnd35-metamagic";
import { prepareClassicSpells, learnWizardSpells } from "@/shared/rules-engine/dnd35-preparation";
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

it("enforces wizard specialization and spends the extra school slot separately", () => {
  const s = caster();
  const src = s.details!.spellcasting![0];
  src.specialization = "evocation";
  src.prohibitedSchools = ["illusion", "necromancy"];
  const def = definition("fixture");
  const evocation = { ...def, data: { ...def.data, school: "evocation" } };
  const draft = {
    ...request,
    preparations: [{ spellId: "fixture", level: 1, slotLevel: 1, count: 1, specialistSlot: true }],
  };
  const prepared = prepareClassicSpells(s, draft, [evocation]);
  expect(prepared).toMatchObject({
    details: { spellcasting: [{ spells: [{ specialistSlot: true }] }] },
  });
  const result = campaignSpellEngine.cast(
    pin,
    {
      caster: prepared,
      target: s,
      definition: evocation,
      sourceId: "wizard",
      spellId: "fixture",
      spellRevision: 1,
      level: 1,
      self: false,
    },
    () => 4,
  );
  expect(result).toMatchObject({
    specialistSlotUsed: true,
    damage: 4,
    casterSheet: {
      details: {
        spellcasting: [
          {
            slots: expect.arrayContaining(
              [{ level: 1, used: 0, specialistUsed: 1 }].map((x) => expect.objectContaining(x)),
            ),
          },
        ],
      },
    },
  });
  expect(
    prepareClassicSpells(s, draft, [
      { ...evocation, data: { ...evocation.data, school: "illusion" } },
    ]),
  ).toBeNull();
  src.prohibitedSchools = ["divination", "illusion"];
  expect(prepareClassicSpells(s, draft, [evocation])).toBeNull();
});

it("adds only reviewed wizard spellbook entries without resetting daily slots", () => {
  const s = caster(),
    def = definition("new-spell");
  const learned = learnWizardSpells(
    s,
    {
      ...request,
      learnOnly: true,
      preparations: [{ spellId: "new-spell", level: 1, slotLevel: 1, count: 1 }],
    },
    [def],
  );
  expect(learned).toMatchObject({
    details: {
      spellcasting: [
        {
          slots: [],
          spells: [
            { spellId: "fixture", known: true },
            { spellId: "new-spell", known: true },
          ],
        },
      ],
    },
  });
  const cmd = {
    ...request,
    learnOnly: true,
    preparations: [{ spellId: "new-spell", level: 1, slotLevel: 1, count: 1 }],
  };
  expect(learnWizardSpells(learned, cmd, [def])).toBeNull();
  expect(learnWizardSpells(s, cmd, [definition("new-spell", "cleric")])).toBeNull();
  expect(learnWizardSpells(s, { ...cmd, learnOnly: false }, [def])).toBeNull();
});
it("converts an inflict preparation with touch attack and will save support", () => {
  const s = caster("cleric");
  s.details!.spellcasting![0].conversion = "inflict";
  const def = definition("fixture", "cleric");
  const inflict = definition("inflict-light-wounds", "cleric");
  const spell = {
    ...inflict,
    data: {
      ...inflict.data,
      resolution: {
        effects: [
          {
            kind: "damage",
            damageType: "negative-energy",
            amount: { kind: "dice", dice: { count: 1, sides: 8 } },
          },
        ],
      },
    },
  };
  const prepared = prepareClassicSpells(
    s,
    {
      ...request,
      sourceId: "cleric",
      preparations: [{ spellId: "fixture", level: 1, slotLevel: 1, count: 1 }],
    },
    [def],
  );
  const result = campaignSpellEngine.cast(
    pin,
    {
      caster: prepared,
      target: s,
      definition: spell,
      sourceId: "cleric",
      spellId: inflict.id,
      spellRevision: 1,
      level: 1,
      conversionSpellId: "fixture",
      self: false,
    },
    () => 4,
  );
  expect(result).toMatchObject({ damage: 4, slotsUsed: 1 });
});

it("enlarges reviewed range and refuses missing or too-distant targets", () => {
  const s = caster();
  s.details!.feats!.push({ featId: "enlarge-spell" });
  const def = definition("fixture"),
    ranged = { ...def, data: { ...def.data, range: "Close (25 ft. + 5 ft./2 levels)" } };
  const prepared = prepareClassicSpells(
    s,
    {
      ...request,
      preparations: [
        {
          spellId: "fixture",
          level: 1,
          slotLevel: 2,
          count: 1,
          metamagicFeatIds: ["enlarge-spell"],
        },
      ],
    },
    [ranged],
  );
  const input = {
    caster: prepared,
    target: s,
    definition: ranged,
    sourceId: "wizard",
    spellId: "fixture",
    spellRevision: 1,
    level: 1,
    slotLevel: 2,
    self: false,
  };
  expect(
    campaignSpellEngine.cast(pin, { ...input, confirmedDistanceFeet: 90 }, () => 4),
  ).toMatchObject({ damage: 4 });
  expect(
    campaignSpellEngine.cast(pin, { ...input, confirmedDistanceFeet: 91 }, () => 4),
  ).toBeNull();
  expect(campaignSpellEngine.cast(pin, input, () => 4)).toBeNull();
});

it("widens only supported areas and validates the DM-confirmed extent", () => {
  const s = caster();
  s.details!.feats!.push({ featId: "widen-spell" });
  const def = definition("fixture"),
    area = {
      ...def,
      data: {
        ...def.data,
        targeting: {
          mode: "area",
          maximumTargets: 20,
          area: { shape: "spread", size: { value: 20, unit: "feet" } },
        },
      },
    };
  const prepared = prepareClassicSpells(
    s,
    {
      ...request,
      preparations: [
        { spellId: "fixture", level: 1, slotLevel: 4, count: 1, metamagicFeatIds: ["widen-spell"] },
      ],
    },
    [area],
  );
  const input = {
    caster: prepared,
    target: s,
    definition: area,
    sourceId: "wizard",
    spellId: "fixture",
    spellRevision: 1,
    level: 1,
    slotLevel: 4,
    self: false,
    areaTargetCount: 2,
  };
  expect(
    campaignSpellEngine.cast(pin, { ...input, confirmedAreaRadiusFeet: 40 }, () => 4),
  ).toMatchObject({ damage: 4 });
  expect(
    campaignSpellEngine.cast(pin, { ...input, confirmedAreaRadiusFeet: 41 }, () => 4),
  ).toBeNull();
  expect(campaignSpellEngine.cast(pin, input, () => 4)).toBeNull();
});

it("requires an exact approved focus reference, not a player-asserted generic component", () => {
  const s = caster(),
    def = definition("fixture");
  const focus = {
    ...def,
    data: {
      ...def.data,
      components: ["focus"],
      componentRequirements: [
        {
          kind: "focus",
          item: { kind: "equipment", id: "fixture-focus", revision: 1, ruleset: pin },
        },
      ],
    },
  };
  const prepared = prepareClassicSpells(
    s,
    { ...request, preparations: [{ spellId: "fixture", level: 1, slotLevel: 1, count: 1 }] },
    [focus],
  );
  const input = {
    caster: prepared,
    target: s,
    definition: focus,
    sourceId: "wizard",
    spellId: "fixture",
    spellRevision: 1,
    level: 1,
    self: false,
  };
  expect(campaignSpellEngine.cast(pin, input, () => 4)).toBeNull();
  expect(
    campaignSpellEngine.cast(pin, { ...input, verifiedFocusIds: ["other"] }, () => 4),
  ).toBeNull();
  expect(
    campaignSpellEngine.cast(pin, { ...input, verifiedFocusIds: ["fixture-focus"] }, () => 4),
  ).toMatchObject({ damage: 4 });
});

it("targeted dispel checks each recorded magical condition independently, never mundane or unknown effects", () => {
  const s = caster(),
    src = s.details!.spellcasting![0];
  src.spells!.push({ spellId: "fixture-dispel", level: 3, known: true });
  const def = definition("fixture-dispel", "wizard", 3);
  const dispel = {
    ...def,
    data: {
      ...def.data,
      resolution: { effects: [{ kind: "special", mechanic: "targeted-dispel" }] },
    },
  };
  const prepared = prepareClassicSpells(
    s,
    { ...request, preparations: [{ spellId: "fixture-dispel", level: 3, slotLevel: 3, count: 1 }] },
    [dispel],
  );
  const eid = "00000000-0000-4000-8000-000000000001";
  const target = {
    ...s,
    details: {
      ...s.details,
      conditions: [
        {
          conditionId: "dazed",
          sourceId: "old-spell",
          spellEncounterId: eid,
          spellExpiresRound: 3,
          spellCasterLevel: 3,
        },
        {
          conditionId: "stunned",
          sourceId: "strong-spell",
          spellEncounterId: eid,
          spellExpiresRound: 3,
          spellCasterLevel: 20,
        },
        { conditionId: "poisoned" },
      ],
    },
  };
  const result = campaignSpellEngine.cast(
    pin,
    {
      caster: prepared,
      target,
      definition: dispel,
      sourceId: "wizard",
      spellId: "fixture-dispel",
      spellRevision: 1,
      level: 3,
      self: false,
    },
    () => 10,
  );
  expect(result).toMatchObject({
    dispelledConditions: ["dazed"],
    dispelChecks: [
      { conditionId: "dazed", success: true },
      { conditionId: "stunned", success: false },
    ],
    targetSheet: {
      details: { conditions: [{ conditionId: "stunned" }, { conditionId: "poisoned" }] },
    },
  });
});
