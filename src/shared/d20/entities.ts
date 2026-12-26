import { z } from "zod";

// Shared record model, not a rules adjudicator. Each plugin defines mechanic
// semantics and validates its own extension before use.
export const entityKindSchema = z.enum([
  "character-sheet",
  "equipment",
  "weapon",
  "armor",
  "magic-item",
  "consumable",
  "race",
  "ancestry",
  "heritage",
  "background",
  "class",
  "subclass",
  "skill",
  "feat",
  "feature",
  "spell",
  "power",
  "condition",
  "creature",
  "template",
  "language",
  "proficiency",
  "deity",
  "domain",
  "damage-type",
  "currency",
]);
export type D20EntityKind = z.infer<typeof entityKindSchema>;
const id = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]*$/);
const title = z.string().trim().min(1).max(120);
const description = z.string().max(4000);
const whole = z.number().int().min(0).max(99_999_999);
const signed = z.number().int().min(-99_999).max(99_999);
const positive = z.number().int().min(1).max(2_147_483_647);
export const d20PinSchema = z.strictObject({
  system: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/),
  rulesetVersion: positive,
  sheetVersion: positive,
});
export const d20EntityReferenceSchema = z.strictObject({
  kind: entityKindSchema,
  id,
  ruleset: d20PinSchema,
  revision: positive,
});
const refOf = <T extends readonly [D20EntityKind, ...D20EntityKind[]]>(kinds: T) =>
  d20EntityReferenceSchema.extend({ kind: z.enum(kinds) });

const scalar = z.union([
  z.string().max(1000),
  z.number().min(-99_999_999).max(99_999_999),
  z.boolean(),
  z.null(),
]);
type ExtensionValue = z.infer<typeof scalar> | ExtensionValue[] | { [key: string]: ExtensionValue };
const extensionValue: z.ZodType<ExtensionValue> = z.lazy(() =>
  z.union([scalar, z.array(extensionValue).max(512), z.record(id, extensionValue)]),
);
const extension = z.record(id, extensionValue).optional();
const source = z.strictObject({
  key: id,
  locator: z.string().max(500),
  license: z.enum(["original", "ogl-1.0a", "orc", "other-approved"]),
  attributionKey: id,
});
export const d20MetadataSchema = z.strictObject({
  visibility: z.enum(["catalog", "private"]),
  tags: z.array(id).max(32),
  source,
});
const base = z.strictObject({
  schemaVersion: z.literal(1),
  id,
  revision: positive,
  ruleset: d20PinSchema,
  name: title,
  summary: description.optional(),
  metadata: d20MetadataSchema,
  // JSON only. Never interpret these properties as executable expressions.
  extension,
});
const dice = z.strictObject({
  count: z.number().int().min(1).max(100),
  sides: z.number().int().min(2).max(1000),
  modifier: signed.optional(),
});
const modifier = z.strictObject({
  statistic: id,
  amount: signed,
  type: id.optional(),
  source: d20EntityReferenceSchema.optional(),
});
const effects = z.array(modifier).max(64).optional();
const prerequisites = z.array(d20EntityReferenceSchema).max(64).optional();
const item = z.strictObject({
  price: z.strictObject({ amount: whole, denomination: id }).optional(),
  weight: z.strictObject({ amount: z.number().min(0).max(99_999_999), unit: id }).optional(),
  slots: z.array(id).max(16).optional(),
  stackable: z.boolean().optional(),
  traits: z.array(id).max(32).optional(),
  effects,
});
const weapon = item.extend({
  damage: z
    .array(z.strictObject({ dice, damageType: id }))
    .min(1)
    .max(8),
  category: id.optional(),
  range: whole.optional(),
  reach: whole.optional(),
  critical: z
    .strictObject({ threatMinimum: z.number().int().min(2).max(20), multiplier: positive })
    .optional(),
});
const armor = item.extend({
  armorBonus: signed.optional(),
  maximumDexterity: signed.optional(),
  checkPenalty: signed.optional(),
  arcaneSpellFailurePercent: z.number().int().min(0).max(100).optional(),
  speed30Feet: whole.optional(),
  speed20Feet: whole.optional(),
  category: id.optional(),
});
const legacyProgression = z
  .strictObject({
    milestones: z
      .array(
        z.strictObject({
          id,
          minimumLevel: positive,
          requirements: prerequisites,
          activationCost: z.strictObject({ amount: whole, denomination: id }).optional(),
          grants: z.array(d20EntityReferenceSchema).max(64).optional(),
          effects,
        }),
      )
      .min(1)
      .max(100),
  })
  .superRefine((v, ctx) => {
    if (
      new Set(v.milestones.map((m) => m.id)).size !== v.milestones.length ||
      v.milestones.some((m, i) => i > 0 && m.minimumLevel < v.milestones[i - 1].minimumLevel)
    )
      ctx.addIssue({ code: "custom", message: "Invalid legacy progression" });
  });
const magicItem = item.extend({
  category: z
    .enum([
      "armor",
      "shield",
      "weapon",
      "potion",
      "oil",
      "ring",
      "rod",
      "scroll",
      "staff",
      "wand",
      "wondrous",
      "cursed",
      "artifact",
      "legacy",
      "enhancement",
      "intelligent",
      "cognizance-crystal",
      "dorje",
      "psicrown",
      "psionic-arms-and-armor",
      "psionic-construct",
      "universal",
      "construct",
    ])
    .optional(),
  treasureTiers: z
    .array(z.enum(["minor", "medium", "major"]))
    .max(3)
    .optional(),
  artifactRank: z.enum(["minor", "major"]).optional(),
  unique: z.boolean().optional(),
  casterLevel: positive.optional(),
  legacyProgression: legacyProgression.optional(),
  baseItem: refOf(["equipment", "weapon", "armor", "consumable"]).optional(),
  activation: id.optional(),
  maximumCharges: whole.optional(),
  grants: z.array(d20EntityReferenceSchema).max(32).optional(),
});
const ability = z.enum(["str", "dex", "con", "int", "wis", "cha"]);
const abilityValue = z
  .strictObject({ score: signed.optional(), modifier: signed.optional() })
  .refine((v) => v.score !== undefined || v.modifier !== undefined, "Record a score or modifier");
const character = z.strictObject({
  // A portable projection, not a second inventory or account balance.
  experience: whole,
  recordedSheet: z.record(id, extensionValue).optional(),
  abilities: z.record(ability, abilityValue),
  ancestry: refOf(["race", "ancestry"]).optional(),
  heritage: refOf(["heritage"]).optional(),
  background: refOf(["background"]).optional(),
  classes: z
    .array(z.strictObject({ definition: refOf(["class", "subclass"]), level: positive }))
    .max(64)
    .optional(),
  feats: z
    .array(refOf(["feat"]))
    .max(256)
    .optional(),
  skills: z
    .array(
      z.strictObject({ skillId: id, rankHalves: whole.optional(), proficiency: id.optional() }),
    )
    .max(128),
  features: z
    .array(refOf(["feature"]))
    .max(256)
    .optional(),
  conditions: z
    .array(refOf(["condition"]))
    .max(64)
    .optional(),
  spells: z
    .array(refOf(["spell", "power"]))
    .max(512)
    .optional(),
  inventoryEntryIds: z.array(id).max(256).optional(),
  resources: z
    .array(z.strictObject({ id, current: signed, maximum: whole.optional() }))
    .max(128)
    .optional(),
});
const progression = z.strictObject({
  hitDie: z.number().int().min(2).max(100).optional(),
  keyAbilities: z.array(ability).max(6).optional(),
  prerequisites,
  grants: z.array(d20EntityReferenceSchema).max(128).optional(),
  progression: z
    .array(
      z.strictObject({
        level: positive,
        grants: z.array(d20EntityReferenceSchema).max(64),
        effects,
      }),
    )
    .max(100)
    .optional(),
});
// Original generic class contract. Sparse milestones are allowed for
// reference-only records; executable progression requires plugin validation.
// Separate class level from total character level and allow epic extensions.
const classLevel = z.number().int().min(1).max(200);
const classGrant = z.strictObject({
  definition: refOf([
    "feature",
    "feat",
    "proficiency",
    "skill",
    "spell",
    "power",
    "domain",
    "subclass",
  ]),
  quantity: positive.optional(),
});
const classChoice = z
  .strictObject({
    id,
    category: id,
    count: z.number().int().min(1).max(64),
    options: z.array(d20EntityReferenceSchema).max(128).optional(),
    selector: id.optional(),
  })
  .refine(
    (v) => !!v.options?.length || !!v.selector,
    "Class choice needs options or a ruleset selector",
  );
const classRequirement = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("ability"), ability, minimum: whole }),
  z.strictObject({ kind: z.literal("character-level"), minimum: classLevel }),
  z.strictObject({
    kind: z.literal("class-level"),
    definition: refOf(["class", "subclass"]),
    minimum: classLevel,
  }),
  z.strictObject({ kind: z.literal("statistic"), statistic: id, minimum: signed }),
  z.strictObject({ kind: z.literal("skill-ranks"), skill: refOf(["skill"]), minimumHalves: whole }),
  z.strictObject({ kind: z.literal("entity"), definition: d20EntityReferenceSchema }),
  z.strictObject({ kind: z.literal("alignment"), allowed: z.array(id).min(1).max(9) }),
  z.strictObject({ kind: z.literal("special"), requirement: id }),
]);
const classMilestone = z.strictObject({
  level: classLevel,
  grants: z.array(d20EntityReferenceSchema).max(64),
  effects,
  typedGrants: z.array(classGrant).max(64).optional(),
  choices: z.array(classChoice).max(32).optional(),
  statistics: z.record(id, signed).optional(),
  resources: z
    .array(z.strictObject({ id, maximum: whole, reset: id.optional() }))
    .max(32)
    .optional(),
  spellSlots: z
    .array(z.strictObject({ rank: z.number().int().min(0).max(20), slots: whole }))
    .max(21)
    .optional(),
});
export const d20ClassDefinitionSchema = progression
  .extend({
    category: z
      .enum(["base", "prestige", "archetype", "subclass", "alternate", "npc", "epic"])
      .optional(),
    parentClass: refOf(["class"]).optional(),
    maximumClassLevel: classLevel.optional(),
    adjudication: z.enum(["reference", "reviewed"]).optional(),
    requirements: z.array(classRequirement).max(64).optional(),
    classSkills: z
      .array(refOf(["skill"]))
      .max(128)
      .optional(),
    startingProficiencies: z
      .array(refOf(["proficiency"]))
      .max(64)
      .optional(),
    skillPoints: z
      .strictObject({
        perLevel: whole,
        firstLevelMultiplier: positive.optional(),
        ability: ability.optional(),
        minimum: whole.optional(),
      })
      .optional(),
    hitPointsPerLevel: whole.optional(),
    casting: z
      .array(
        z.strictObject({
          tradition: id,
          ability: ability,
          mode: id,
          maximumRank: z.number().int().min(0).max(20),
          list: refOf(["class", "subclass", "domain"]).optional(),
          progressionKey: id.optional(),
        }),
      )
      .max(8)
      .optional(),
    // Named formula selectors are plugin keys, not executable expressions.
    statisticProgressions: z.record(id, id).optional(),
    progression: z.array(classMilestone).max(200).optional(),
  })
  .superRefine((v, ctx) => {
    const rows = v.progression ?? [];
    const unique = (items: readonly unknown[]) =>
      new Set(items.map((x) => JSON.stringify(x))).size === items.length;
    if (
      rows.some((row, i) => i > 0 && row.level <= rows[i - 1].level) ||
      rows.some((row) => v.maximumClassLevel !== undefined && row.level > v.maximumClassLevel)
    )
      ctx.addIssue({
        code: "custom",
        message: "Class levels must be unique, ordered and within cap",
      });
    for (const row of rows) {
      if (
        !unique((row.choices ?? []).map((x) => x.id)) ||
        !unique((row.resources ?? []).map((x) => x.id)) ||
        !unique((row.spellSlots ?? []).map((x) => x.rank))
      )
        ctx.addIssue({
          code: "custom",
          message: "Duplicate class level choice, resource or slot rank",
        });
      if (row.choices?.some((c) => c.options && (!unique(c.options) || c.count > c.options.length)))
        ctx.addIssue({ code: "custom", message: "Invalid class choice options" });
    }
    if (
      !unique(v.classSkills ?? []) ||
      !unique(v.startingProficiencies ?? []) ||
      !unique(v.keyAbilities ?? [])
    )
      ctx.addIssue({ code: "custom", message: "Duplicate class skill, proficiency or ability" });
    if (v.adjudication === "reviewed" && (!v.maximumClassLevel || !v.category || !rows.length))
      ctx.addIssue({
        code: "custom",
        message: "Reviewed class needs a category, cap and progression",
      });
  });
export type D20ClassDefinition = z.infer<typeof d20ClassDefinitionSchema>;
const abilityDefinition = z.strictObject({
  prerequisites,
  effects,
  grants: z.array(d20EntityReferenceSchema).max(64).optional(),
});
// Semantic definitions are declarative records. Ruleset plugins decide which
// subset they can adjudicate, and must refuse unsupported mechanics.
const spellMeasure = z.strictObject({ value: whole, unit: id });
const spellAmount = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("fixed"), value: whole }),
  z.strictObject({
    kind: z.literal("dice"),
    dice,
    scaling: z
      .strictObject({
        basis: id,
        step: positive,
        maximum: positive.optional(),
        dicePerStep: positive.optional(),
        modifierPerStep: signed.optional(),
      })
      .optional(),
  }),
]);
const spellEffect = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("damage"), damageType: id, amount: spellAmount }),
  z.strictObject({ kind: z.literal("healing"), amount: spellAmount }),
  z.strictObject({
    kind: z.literal("condition"),
    condition: refOf(["condition"]),
    operation: z.enum(["apply", "remove"]),
    duration: spellMeasure.optional(),
  }),
  z.strictObject({ kind: z.literal("modifier"), modifier, duration: spellMeasure.optional() }),
  z.strictObject({
    kind: z.literal("temporary-hit-points"),
    amount: spellAmount,
    duration: spellMeasure.optional(),
  }),
  z.strictObject({
    kind: z.literal("summon"),
    creature: refOf(["creature"]),
    quantity: positive,
    duration: spellMeasure.optional(),
  }),
  z.strictObject({ kind: z.literal("resource"), resource: id, amount: signed }),
  z.strictObject({ kind: z.literal("special"), mechanic: id }),
]);
export const d20SpellDefinitionSchema = abilityDefinition
  .extend({
    // Legacy human-readable fields remain intact and retain their fingerprints.
    level: whole,
    traditions: z.array(id).max(16).optional(),
    school: id.optional(),
    subschool: id.optional(),
    descriptors: z.array(id).max(32).optional(),
    castingTime: z.string().max(120).optional(),
    range: z.string().max(120).optional(),
    duration: z.string().max(120).optional(),
    components: z.array(id).max(16).optional(),
    componentRequirements: z
      .array(
        z.discriminatedUnion("kind", [
          z.strictObject({ kind: z.literal("verbal") }),
          z.strictObject({ kind: z.literal("somatic") }),
          z.strictObject({
            kind: z.literal("material"),
            item: refOf(["equipment", "consumable", "magic-item"]).optional(),
            description: z.string().min(1).max(500).optional(),
            quantity: positive,
            consumed: z.boolean(),
            cost: z.strictObject({ amount: whole, denomination: id }).optional(),
          }),
          z.strictObject({
            kind: z.enum(["focus", "divine-focus"]),
            item: refOf(["equipment", "magic-item"]).optional(),
            description: z.string().min(1).max(500).optional(),
            cost: z.strictObject({ amount: whole, denomination: id }).optional(),
          }),
          z.strictObject({ kind: z.literal("special"), requirement: id }),
        ]),
      )
      .max(32)
      .optional(),

    savingThrow: id.optional(),
    // A spell may be on multiple class lists at different levels.
    spellLists: z
      .array(z.strictObject({ source: refOf(["class", "subclass", "domain"]), level: whole }))
      .max(64)
      .optional(),
    traits: z.array(id).max(32).optional(),
    casting: z
      .strictObject({
        time: spellMeasure.optional(),
        action: id.optional(),
        modes: z.array(id).max(16).optional(),
        costs: z
          .array(
            z.strictObject({
              resource: id,
              amount: whole,
              consumed: z.boolean().optional(),
              item: refOf(["equipment", "consumable", "magic-item", "currency"]).optional(),
            }),
          )
          .max(32)
          .optional(),
        concentration: z.boolean().optional(),
        ritual: z.boolean().optional(),
      })
      .optional(),
    targeting: z
      .strictObject({
        mode: z.enum([
          "self",
          "touch",
          "creature",
          "object",
          "point",
          "area",
          "multiple",
          "special",
        ]),
        range: spellMeasure.optional(),
        minimumTargets: whole.optional(),
        maximumTargets: positive.optional(),
        area: z.strictObject({ shape: id, size: spellMeasure }).optional(),
        eligibleCreatureTypes: z.array(id).max(32).optional(),
        lineOfSight: z.boolean().optional(),
        lineOfEffect: z.boolean().optional(),
        willing: z.boolean().optional(),
      })
      .refine(
        (v) => (v.minimumTargets ?? 0) <= (v.maximumTargets ?? Number.POSITIVE_INFINITY),
        "Invalid target count",
      )
      .optional(),
    persistence: z
      .strictObject({
        mode: z.enum([
          "instantaneous",
          "timed",
          "concentration",
          "permanent",
          "until-discharged",
          "special",
        ]),
        duration: spellMeasure.optional(),
        dismissible: z.boolean().optional(),
        repeat: id.optional(),
      })
      .optional(),
    resolution: z
      .strictObject({
        attack: id.optional(),
        save: z
          .strictObject({
            statistic: id,
            outcomes: z
              .array(z.strictObject({ degree: id, result: id }))
              .min(1)
              .max(8),
          })
          .optional(),
        resistance: z.boolean().optional(),
        effects: z.array(spellEffect).max(64),
      })
      .optional(),
  })
  .superRefine((spell, ctx) => {
    if (spell.spellLists) {
      const keys = spell.spellLists.map((v) => JSON.stringify(v.source));
      if (new Set(keys).size !== keys.length)
        ctx.addIssue({ code: "custom", message: "Duplicate spell-list source" });
    }
    if (spell.resolution?.save) {
      const degrees = spell.resolution.save.outcomes.map((v) => v.degree);
      if (new Set(degrees).size !== degrees.length)
        ctx.addIssue({ code: "custom", message: "Duplicate save outcome" });
    }
  });
export type D20SpellDefinition = z.infer<typeof d20SpellDefinitionSchema>;
const spell = d20SpellDefinitionSchema;
const creature = z.strictObject({
  level: signed.optional(),
  size: id.optional(),
  type: id.optional(),
  abilities: z.partialRecord(ability, abilityValue).optional(),
  hitPoints: whole.optional(),
  armorClass: signed.optional(),
  features: z.array(d20EntityReferenceSchema).max(128).optional(),
  effects,
});
const simple = z.strictObject({ effects, prerequisites });
const shape = <K extends D20EntityKind, T extends z.ZodType>(kind: K, data: T) =>
  base.extend({ kind: z.literal(kind), data });

const union = z.discriminatedUnion("kind", [
  shape("character-sheet", character),
  shape("equipment", item),
  shape("weapon", weapon),
  shape("armor", armor),
  shape("magic-item", magicItem),
  shape("consumable", magicItem),
  shape("race", progression),
  shape("ancestry", progression),
  shape("heritage", progression),
  shape("background", abilityDefinition),
  shape("class", d20ClassDefinitionSchema),
  shape("subclass", d20ClassDefinitionSchema),
  shape(
    "skill",
    z.strictObject({
      keyAbility: ability.optional(),
      trainedOnly: z.boolean().optional(),
      effects,
    }),
  ),
  shape(
    "feat",
    abilityDefinition.extend({
      categories: z.array(id).max(16).optional(),
      repeatable: z.boolean().optional(),
      fighterBonus: z.boolean().optional(),
      requirements: z
        .array(
          z.discriminatedUnion("kind", [
            z.strictObject({ kind: z.literal("ability"), ability, minimum: whole }),
            z.strictObject({ kind: z.literal("base-attack"), minimum: whole }),
            z.strictObject({ kind: z.literal("skill-ranks"), skill: id, minimum: whole }),
            z.strictObject({ kind: z.literal("feat"), definition: refOf(["feat"]) }),
            z.strictObject({ kind: z.literal("special"), requirement: id }),
          ]),
        )
        .max(64)
        .optional(),
    }),
  ),
  shape("feature", abilityDefinition),
  shape("spell", spell),
  shape("power", spell),
  shape("condition", simple),
  shape("creature", creature),
  shape("template", creature),
  shape("language", simple),
  shape("proficiency", simple),
  shape("deity", simple),
  shape("domain", abilityDefinition),
  shape("damage-type", simple),
  shape("currency", z.strictObject({ symbol: title.optional() })),
]);
export type D20Entity = z.infer<typeof union>;
const samePin = (a: z.infer<typeof d20PinSchema>, b: z.infer<typeof d20PinSchema>) =>
  a.system === b.system &&
  a.rulesetVersion === b.rulesetVersion &&
  a.sheetVersion === b.sheetVersion;

// Bound unknown JSON before recursive parsing. Reject hostile depth and oversized
// records and prevent metadata extension from masquerading as a trusted reference.
export const d20EntitySchema = z
  .unknown()
  .superRefine((raw, ctx) => {
    const pending: { value: unknown; depth: number }[] = [{ value: raw, depth: 0 }];
    let count = 0;
    while (pending.length) {
      const next = pending.pop();
      if (!next) break;
      const { value, depth } = next;
      if (++count > 6000 || depth > 16) {
        ctx.addIssue({ code: "custom", message: "Entity exceeds structural limits" });
        return;
      }
      if (
        typeof value === "bigint" ||
        typeof value === "function" ||
        typeof value === "symbol" ||
        (typeof value === "number" && !Number.isFinite(value))
      ) {
        ctx.addIssue({ code: "custom", message: "Invalid JSON value" });
        return;
      }
      if (value !== null && typeof value === "object") {
        if (
          (!Array.isArray(value) &&
            Object.getPrototypeOf(value) !== Object.prototype &&
            Object.getPrototypeOf(value) !== null) ||
          Object.keys(value).some((k) => ["__proto__", "constructor", "prototype"].includes(k))
        ) {
          ctx.addIssue({ code: "custom", message: "Invalid JSON object" });
          return;
        }
        const children = Object.values(value);
        if (children.length > 6000) {
          ctx.addIssue({ code: "custom", message: "Entity exceeds structural limits" });
          return;
        }
        for (const child of children) pending.push({ value: child, depth: depth + 1 });
      }
    }
    if ((JSON.stringify(raw)?.length ?? 0) > 48_000)
      ctx.addIssue({ code: "custom", message: "Entity exceeds storage limit" });
  })
  .pipe(union)
  .superRefine((entity, ctx) => {
    if (entity.kind === "character-sheet" && entity.metadata.visibility !== "private")
      ctx.addIssue({ code: "custom", message: "Character sheets must be private" });
    if (
      (entity.kind === "class" || entity.kind === "subclass") &&
      entity.data.parentClass?.id === entity.id
    )
      ctx.addIssue({ code: "custom", message: "Class cannot be its own parent" });
    const pending: unknown[] = [
      entity.kind === "character-sheet"
        ? { ...entity.data, recordedSheet: undefined }
        : entity.data,
    ];
    while (pending.length) {
      const value = pending.pop();
      if (value && typeof value === "object") {
        const parsed = d20EntityReferenceSchema.safeParse(value);
        if (parsed.success && !samePin(entity.ruleset, parsed.data.ruleset))
          ctx.addIssue({ code: "custom", message: "Cross-ruleset reference" });
        pending.push(...Object.values(value));
      }
    }
  });

export function entityReference(entity: D20Entity) {
  return d20EntityReferenceSchema.parse({
    kind: entity.kind,
    id: entity.id,
    revision: entity.revision,
    ruleset: entity.ruleset,
  });
}

export function createD20Catalog(records: readonly unknown[]) {
  const key = (ref: z.infer<typeof d20EntityReferenceSchema>) =>
    JSON.stringify([
      ref.ruleset.system,
      ref.ruleset.rulesetVersion,
      ref.ruleset.sheetVersion,
      ref.kind,
      ref.id,
      ref.revision,
    ]);
  const entries = new Map<string, D20Entity>();
  for (const raw of records) {
    const entity = d20EntitySchema.parse(raw);
    const k = key(entityReference(entity));
    if (entries.has(k)) throw new Error("Duplicate catalog entity");
    if (entity.metadata.visibility !== "catalog")
      throw new Error("Private character or entity records cannot be catalog entries");
    entries.set(k, entity);
  }
  return Object.freeze({
    resolve(raw: unknown): D20Entity | null {
      const parsed = d20EntityReferenceSchema.safeParse(raw);
      if (!parsed.success) return null;
      const entity = entries.get(key(parsed.data));
      return entity ? d20EntitySchema.parse(entity) : null;
    },
  });
}

// Private inventory state is not a public catalog definition. Adapters and
// persistence services must authorize the owning campaign/character separately.
export const d20OwnedItemSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id,
    campaignId: id,
    characterId: id,
    revision: positive,
    metadata: d20MetadataSchema.extend({ visibility: z.literal("private") }),
    definition: refOf(["equipment", "weapon", "armor", "magic-item", "consumable"]),
    quantity: z.number().int().min(1).max(99_999_999),
    equippedSlots: z.array(id).max(16).optional(),
    charges: z
      .strictObject({ current: whole, maximum: whole })
      .refine((v) => v.current <= v.maximum, "Charges exceed maximum")
      .optional(),
    condition: id.optional(),
    unlockedLegacyMilestones: z.array(id).max(100).optional(),
  })
  .superRefine((value, ctx) => {
    if (
      value.unlockedLegacyMilestones &&
      new Set(value.unlockedLegacyMilestones).size !== value.unlockedLegacyMilestones.length
    )
      ctx.addIssue({ code: "custom", message: "Duplicate legacy milestone" });
    if (value.equippedSlots && new Set(value.equippedSlots).size !== value.equippedSlots.length)
      ctx.addIssue({ code: "custom", message: "Duplicate equipped slot" });
  });
export type D20OwnedItem = z.infer<typeof d20OwnedItemSchema>;
