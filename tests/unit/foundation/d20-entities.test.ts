import { describe, expect, it } from "vitest";
import {
  createD20Catalog,
  d20OwnedItemSchema,
  d20EntitySchema,
  entityKindSchema,
  entityReference,
} from "@/shared/d20/entities";
import { projectD20Character } from "@/shared/d20/character-projection";
import { CampaignSystem, newBuiltInSheet } from "@/shared/schemas/campaign-persistence";

const pin = { system: "synthetic-d20", rulesetVersion: 1, sheetVersion: 1 };
const base = {
  schemaVersion: 1,
  revision: 1,
  ruleset: pin,
  id: "example",
  name: "Original fixture",
  metadata: {
    visibility: "catalog",
    tags: [],
    source: {
      key: "test",
      locator: "local original fixture",
      license: "original",
      attributionKey: "test",
    },
  },
};
const entity = (kind: string, data: unknown, rest = {}) => ({
  ...base,
  metadata: { ...base.metadata, visibility: kind === "character-sheet" ? "private" : "catalog" },
  kind,
  data,
  ...rest,
});
const reference = { kind: "weapon", id: "example", revision: 1, ruleset: pin };
const weapon = entity("weapon", {
  damage: [{ dice: { count: 1, sides: 8 }, damageType: "slashing" }],
  weight: { amount: 2, unit: "lb" },
});
describe("generic D20 entities", () => {
  it("validates all entity kinds with appropriate typed fields", () => {
    for (const kind of entityKindSchema.options) {
      const data =
        kind === "character-sheet"
          ? {
              experience: 0,
              abilities: Object.fromEntries(
                ["str", "dex", "con", "int", "wis", "cha"].map((k) => [k, { score: 10 }]),
              ),
              skills: [],
            }
          : kind === "weapon"
            ? weapon.data
            : kind === "spell" || kind === "power"
              ? { level: 1 }
              : {};
      expect(d20EntitySchema.safeParse(entity(kind, data)).success, kind).toBe(true);
    }
  });
  it("preserves typed magic item links, source and plugin JSON extensions", () => {
    const value = entity(
      "magic-item",
      { baseItem: reference, maximumCharges: 3, grants: [{ ...reference, kind: "spell" }] },
      { extension: { property: { rank: 2, enabled: true } } },
    );
    expect(d20EntitySchema.parse(value)).toEqual(value);
    expect(
      d20EntitySchema.safeParse(entity("magic-item", { baseItem: { ...reference, kind: "class" } }))
        .success,
    ).toBe(false);
    expect(
      d20EntitySchema.safeParse(
        entity("weapon", { damage: [{ dice: { count: 0, sides: 1 }, damageType: "slashing" }] }),
      ).success,
    ).toBe(false);
    expect(
      d20EntitySchema.safeParse(entity("armor", { price: { amount: -1, denomination: "gp" } }))
        .success,
    ).toBe(false);
    expect(d20EntitySchema.safeParse(entity("equipment", { quantity: 5 })).success).toBe(false);
  });
  it("rejects cross-edition or revision-mismatched catalog references", () => {
    expect(
      d20EntitySchema.safeParse(
        entity("magic-item", { baseItem: { ...reference, ruleset: { ...pin, system: "other" } } }),
      ).success,
    ).toBe(false);
    const catalog = createD20Catalog([
      weapon,
      { ...weapon, ruleset: { ...pin, rulesetVersion: 2 } },
      { ...weapon, revision: 2 },
    ]);
    expect(catalog.resolve(reference)).toEqual(weapon);
    expect(catalog.resolve({ ...reference, revision: 2 })).toMatchObject({ revision: 2 });
    expect(catalog.resolve({ ...reference, ruleset: { ...pin, rulesetVersion: 2 } })).toMatchObject(
      { ruleset: { rulesetVersion: 2 } },
    );
    expect(catalog.resolve({ ...reference, revision: 3 })).toBeNull();
    expect(catalog.resolve({ ...reference, kind: "armor" })).toBeNull();
    expect(catalog.resolve(null)).toBeNull();
    expect(() => createD20Catalog([weapon, weapon])).toThrow("Duplicate");
    const resolved = catalog.resolve(reference)!;
    resolved.name = "tampered";
    expect(catalog.resolve(reference)?.name).toBe(base.name);
    expect(entityReference(d20EntitySchema.parse(weapon))).toEqual(reference);
  });
  it("rejects malformed, cyclic, unsafe and oversized extension records", () => {
    let nested: unknown = "value";
    for (let i = 0; i < 20; i++) nested = { nested };
    const cyclic: Record<string, unknown> = {};
    cyclic.cycle = cyclic;
    for (const raw of [
      entity("equipment", {}, { extension: { nested } }),
      entity("equipment", {}, { extension: cyclic }),
      entity("equipment", {}, { extension: { bad: NaN } }),
      entity("equipment", {}, { extension: { bad: 1n } }),
      entity("equipment", {}, { extension: { bad: () => 0 } }),
      entity("equipment", {}, { extension: { bad: Symbol() } }),
      entity("equipment", {}, { extension: { bad: new Date() } }),
      entity("equipment", {}, { extension: JSON.parse('{"__proto__":{"polluted":true}}') }),
      entity(
        "equipment",
        {},
        { extension: { huge: Array.from({ length: 100 }, () => "x".repeat(500)) } },
      ),
      entity(
        "equipment",
        {},
        { extension: Object.fromEntries(Array.from({ length: 6001 }, (_, i) => ["key" + i, 1])) },
      ),
      entity(
        "equipment",
        {},
        { extension: { huge: Array.from({ length: 64 }, () => Array(100).fill(1)) } },
      ),
    ])
      expect(d20EntitySchema.safeParse(raw).success).toBe(false);
  });
  it("models owned equipment separately from immutable catalog definitions", () => {
    const owned = {
      schemaVersion: 1,
      id: "instance",
      campaignId: "campaign",
      characterId: "hero",
      revision: 1,
      metadata: { ...base.metadata, visibility: "private" },
      definition: reference,
      quantity: 1,
      equippedSlots: ["hand"],
      charges: { current: 2, maximum: 3 },
    };
    expect(d20OwnedItemSchema.parse(owned)).toEqual(owned);
    for (const patch of [
      { quantity: 0 },
      { definition: { ...reference, kind: "class" } },
      { charges: { current: 4, maximum: 3 } },
      { equippedSlots: ["hand", "hand"] },
    ])
      expect(d20OwnedItemSchema.safeParse({ ...owned, ...patch }).success).toBe(false);
    expect(() => createD20Catalog([owned])).toThrow();
  });
  it("projects both existing sheets losslessly and excludes private characters from catalog", () => {
    for (const system of [CampaignSystem.Dnd35, CampaignSystem.Pathfinder2eRemaster]) {
      const sheet = newBuiltInSheet(system);
      const input = {
        id: "hero",
        name: "Hero",
        revision: 3,
        ruleset: { system, rulesetVersion: 1, sheetVersion: 1 },
        sheet,
      };
      const character = projectD20Character(input)!;
      expect(character.data.recordedSheet).toEqual(sheet);
      expect(character.data.abilities.str).toEqual(
        system === CampaignSystem.Dnd35 ? { score: 10 } : { modifier: 0 },
      );
      expect(character.revision).toBe(3);
      expect(() => createD20Catalog([character])).toThrow("Private character");
      expect(
        projectD20Character({ ...input, ruleset: { ...input.ruleset, rulesetVersion: 2 } }),
      ).toBeNull();
      expect(
        projectD20Character({ ...input, ruleset: { ...input.ruleset, system: "other" } }),
      ).toBeNull();
      expect(projectD20Character({ ...input, sheet: null })).toBeNull();
      expect(projectD20Character({ ...input, name: "" })).toBeNull();
    }
  });
});

describe("generic spell definitions", () => {
  const classRef = { ...reference, kind: "class", id: "fixture-class" };
  const condition = { ...reference, kind: "condition", id: "fixture-condition" };
  const data = {
    level: 3,
    school: "evocation",
    subschool: "fixture-subschool",
    descriptors: ["fire"],
    traditions: ["arcane"],
    traits: ["concentrate"],
    components: ["verbal", "somatic", "material", "focus", "divine-focus"],
    componentRequirements: [
      { kind: "verbal" },
      { kind: "somatic" },
      {
        kind: "material",
        item: { ...reference, kind: "consumable" },
        quantity: 1,
        consumed: true,
        cost: { amount: 10, denomination: "gp" },
      },
      { kind: "focus", description: "Original crystal fixture" },
      { kind: "divine-focus", item: { ...reference, kind: "equipment" } },
      { kind: "special", requirement: "plugin-component" },
    ],
    spellLists: [
      { source: classRef, level: 3 },
      { source: { ...classRef, id: "second-class" }, level: 4 },
    ],
    casting: {
      time: { value: 1, unit: "action" },
      action: "standard",
      modes: ["prepared"],
      costs: [{ resource: "spell-slot", amount: 1 }],
      concentration: false,
    },
    targeting: {
      mode: "area",
      range: { value: 60, unit: "feet" },
      area: { shape: "burst", size: { value: 20, unit: "feet" } },
      minimumTargets: 1,
      maximumTargets: 10,
      lineOfEffect: true,
    },
    persistence: { mode: "timed", duration: { value: 3, unit: "rounds" }, dismissible: true },
    resolution: {
      save: {
        statistic: "reflex",
        outcomes: [
          { degree: "success", result: "half" },
          { degree: "failure", result: "full" },
        ],
      },
      resistance: true,
      effects: [
        {
          kind: "damage",
          damageType: "fire",
          amount: {
            kind: "dice",
            dice: { count: 2, sides: 6 },
            scaling: { basis: "caster-level", step: 2, maximum: 10, dicePerStep: 1 },
          },
        },
        { kind: "condition", condition, operation: "apply", duration: { value: 1, unit: "round" } },
        { kind: "healing", amount: { kind: "fixed", value: 4 } },
        { kind: "temporary-hit-points", amount: { kind: "fixed", value: 2 } },
        { kind: "modifier", modifier: { statistic: "armor-class", amount: 2 } },
        { kind: "summon", creature: { ...reference, kind: "creature" }, quantity: 1 },
        { kind: "resource", resource: "mana", amount: -1 },
        { kind: "special", mechanic: "plugin-owned" },
      ],
    },
  };
  it("round-trips typed spell schools, class lists, targeting, costs, duration and effects", () => {
    const spell = entity("spell", data);
    expect(d20EntitySchema.parse(spell)).toEqual(spell);
    const other = entity(
      "spell",
      { ...data, school: "illusion", subschool: "phantasm" },
      { ruleset: pin, revision: 2 },
    );
    expect(
      createD20Catalog([spell, other]).resolve({ ...reference, kind: "spell", revision: 2 }),
    ).toEqual(other);
    expect(d20EntitySchema.parse(entity("power", data))).toEqual(entity("power", data));
    expect(d20EntitySchema.parse(entity("spell", { level: 1, school: "abjuration" }))).toEqual(
      entity("spell", { level: 1, school: "abjuration" }),
    );
  });
  it("rejects malformed spell mechanics and cross-ruleset references", () => {
    for (const patch of [
      { school: "not a stable identifier" },
      { componentRequirements: [{ kind: "material", quantity: 0, consumed: true }] },
      { componentRequirements: [{ kind: "focus", consumed: true }] },
      {
        componentRequirements: [
          {
            kind: "material",
            quantity: 1,
            consumed: true,
            item: { ...reference, kind: "consumable", ruleset: { ...pin, system: "other" } },
          },
        ],
      },
      { spellLists: [data.spellLists[0], data.spellLists[0]] },
      {
        spellLists: [{ source: { ...classRef, ruleset: { ...pin, rulesetVersion: 2 } }, level: 1 }],
      },
      { targeting: { mode: "multiple", minimumTargets: 4, maximumTargets: 2 } },
      { casting: { costs: [{ resource: "slot", amount: -1 }] } },
      { persistence: { mode: "unknown" } },
      {
        resolution: {
          effects: [
            {
              kind: "damage",
              damageType: "fire",
              amount: { kind: "dice", dice: { count: 0, sides: 6 } },
            },
          ],
        },
      },
      {
        resolution: {
          effects: [
            {
              kind: "condition",
              condition: { ...condition, ruleset: { ...pin, system: "other" } },
              operation: "apply",
            },
          ],
        },
      },
      {
        resolution: {
          save: {
            statistic: "reflex",
            outcomes: [
              { degree: "success", result: "half" },
              { degree: "success", result: "none" },
            ],
          },
          effects: [],
        },
      },
      { resolution: { effects: [{ kind: "special", mechanic: "plugin", code: "execute" }] } },
    ])
      expect(d20EntitySchema.safeParse(entity("spell", { ...data, ...patch })).success).toBe(false);
  });
});

it("models original legacy progression without granting protected book content", () => {
  const legacy = entity("magic-item", {
    category: "legacy",
    legacyProgression: {
      milestones: [
        {
          id: "awakening",
          minimumLevel: 3,
          activationCost: { amount: 50, denomination: "gp" },
          effects: [{ statistic: "armor-class", amount: 1 }],
        },
        { id: "ascension", minimumLevel: 8, grants: [{ ...reference, kind: "feature" }] },
      ],
    },
  });
  expect(d20EntitySchema.parse(legacy)).toEqual(legacy);
  expect(
    d20EntitySchema.safeParse({
      ...legacy,
      data: {
        ...legacy.data,
        legacyProgression: {
          milestones: [
            { id: "same", minimumLevel: 5 },
            { id: "same", minimumLevel: 4 },
          ],
        },
      },
    }).success,
  ).toBe(false);
  const artifact = entity("magic-item", {
    category: "artifact",
    artifactRank: "major",
    unique: true,
  });
  expect(d20EntitySchema.parse(artifact)).toEqual(artifact);
});

describe("generic class and subclass definitions", () => {
  const feature = { ...reference, kind: "feature", id: "fixture-feature" };
  const cls = { ...reference, kind: "class", id: "fixture-base" };
  const skill = { ...reference, kind: "skill", id: "fixture-skill" };
  const data = {
    category: "prestige",
    maximumClassLevel: 10,
    adjudication: "reviewed",
    hitDie: 8,
    keyAbilities: ["int"],
    requirements: [
      { kind: "class-level", definition: cls, minimum: 5 },
      { kind: "skill-ranks", skill, minimumHalves: 8 },
    ],
    classSkills: [skill],
    skillPoints: { perLevel: 4, firstLevelMultiplier: 4, ability: "int", minimum: 1 },
    statisticProgressions: { "base-attack": "three-quarter", fortitude: "good" },
    casting: [{ tradition: "arcane", ability: "int", mode: "prepared", maximumRank: 9, list: cls }],
    progression: [
      {
        level: 1,
        grants: [feature],
        statistics: { "base-attack": 0 },
        typedGrants: [{ definition: feature }],
        choices: [
          { id: "feature-choice", category: "bonus-feature", count: 1, options: [feature] },
        ],
        resources: [{ id: "points", maximum: 2, reset: "day" }],
        spellSlots: [{ rank: 1, slots: 2 }],
      },
      { level: 10, grants: [feature] },
    ],
  };
  it("preserves exact references, metadata and independent edition-specific progression", () => {
    const e = entity("class", data);
    expect(d20EntitySchema.parse(e)).toEqual(e);
    expect(createD20Catalog([e]).resolve(entityReference(d20EntitySchema.parse(e)))).toEqual(e);
    const other = { ...pin, system: "alternate-rules" };
    const alternate = entity(
      "subclass",
      {
        category: "subclass",
        parentClass: { ...cls, ruleset: other },
        maximumClassLevel: 200,
        progression: [
          {
            level: 1,
            grants: [],
            choices: [
              { id: "class-feat", category: "feat", count: 1, selector: "eligible-class-feat" },
            ],
          },
          { level: 200, grants: [], statistics: { proficiency: 42 } },
        ],
      },
      { ruleset: other },
    );
    expect(d20EntitySchema.safeParse(alternate).success).toBe(true);
  });
  it("fails closed on bad progression, duplicate rows, forged pins and invalid choice counts", () => {
    for (const patch of [
      { maximumClassLevel: 5 },
      { progression: [data.progression[1], data.progression[0]] },
      { progression: [data.progression[0], data.progression[0]] },
      { classSkills: [skill, skill] },
      { keyAbilities: ["int", "int"] },
      { startingProficiencies: [skill] },
      { adjudication: "reviewed", category: undefined },
      {
        requirements: [
          {
            kind: "class-level",
            definition: { ...cls, ruleset: { ...pin, rulesetVersion: 2 } },
            minimum: 1,
          },
        ],
      },
      {
        progression: [
          {
            ...data.progression[0],
            choices: [{ id: "bad", category: "feat", count: 2, options: [feature] }],
          },
        ],
      },
      {
        progression: [
          {
            ...data.progression[0],
            spellSlots: [
              { rank: 1, slots: 1 },
              { rank: 1, slots: 2 },
            ],
          },
        ],
      },
      { parentClass: { ...cls, id: base.id } },
    ])
      expect(d20EntitySchema.safeParse(entity("class", { ...data, ...patch })).success).toBe(false);
  });
});
