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
  category: id.optional(),
});
const magicItem = item.extend({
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
const abilityDefinition = z.strictObject({
  prerequisites,
  effects,
  grants: z.array(d20EntityReferenceSchema).max(64).optional(),
});
const spell = abilityDefinition.extend({
  level: whole,
  traditions: z.array(id).max(16).optional(),
  school: id.optional(),
  castingTime: z.string().max(120).optional(),
  range: z.string().max(120).optional(),
  duration: z.string().max(120).optional(),
  components: z.array(id).max(16).optional(),
  savingThrow: id.optional(),
});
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
  shape("class", progression),
  shape("subclass", progression),
  shape(
    "skill",
    z.strictObject({
      keyAbility: ability.optional(),
      trainedOnly: z.boolean().optional(),
      effects,
    }),
  ),
  shape("feat", abilityDefinition),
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
  })
  .superRefine((value, ctx) => {
    if (value.equippedSlots && new Set(value.equippedSlots).size !== value.equippedSlots.length)
      ctx.addIssue({ code: "custom", message: "Duplicate equipped slot" });
  });
export type D20OwnedItem = z.infer<typeof d20OwnedItemSchema>;
