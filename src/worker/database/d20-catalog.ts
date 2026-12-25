import {
  d20EntitySchema,
  d20EntityReferenceSchema,
  entityReference,
  type D20Entity,
} from "@/shared/d20/entities";
import { z } from "zod";

// Stable field order for equivalent documents irrespective of object insertion
// order. JSON is bounded and validated by the entity schema first.
export function canonicalD20Document(value: unknown): string {
  if (Array.isArray(value)) return "[" + value.map(canonicalD20Document).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => JSON.stringify(k) + ":" + canonicalD20Document(v))
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
}
export async function d20Fingerprint(entity: D20Entity) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(canonicalD20Document(entity)),
  );
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
const vectorMetadataSchema = d20EntityReferenceSchema.omit({ ruleset: true }).extend({
  system: z.string(),
  rulesetVersion: z.number().int().positive(),
  sheetVersion: z.number().int().positive(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  visibility: z.literal("catalog"),
  classCategory: z
    .enum(["base", "prestige", "archetype", "subclass", "alternate", "npc", "epic"])
    .optional(),
  maximumClassLevel: z.number().int().min(1).max(200).optional(),
  school: z.string().min(1).max(128).optional(),
  subschool: z.string().min(1).max(128).optional(),
});
export async function d20VectorMetadata(entity: D20Entity) {
  if (entity.metadata.visibility !== "catalog" || entity.kind === "character-sheet")
    throw new Error("Private entity cannot be indexed");
  return vectorMetadataSchema.parse({
    kind: entity.kind,
    id: entity.id,
    revision: entity.revision,
    ...entity.ruleset,
    fingerprint: await d20Fingerprint(entity),
    visibility: "catalog",
    ...(entity.kind === "class" || entity.kind === "subclass"
      ? {
          ...(entity.data.category ? { classCategory: entity.data.category } : {}),
          ...(entity.data.maximumClassLevel
            ? { maximumClassLevel: entity.data.maximumClassLevel }
            : {}),
        }
      : {}),
    ...(entity.kind === "spell" || entity.kind === "power"
      ? {
          ...(entity.data.school ? { school: entity.data.school } : {}),
          ...(entity.data.subschool ? { subschool: entity.data.subschool } : {}),
        }
      : {}),
  });
}
export function createD20CatalogStore(db: D1Database) {
  const primary = () => db.withSession("first-primary");
  return {
    // Only approved operator/catalog ingestion may invoke this. Immutable
    // revisions: a conflicting re-publication cannot silently overwrite data.
    async publish(raw: unknown) {
      const entity = d20EntitySchema.parse(raw);
      const meta = await d20VectorMetadata(entity);
      await primary()
        .prepare(
          "INSERT INTO d20_catalog_entities(system,ruleset_version,sheet_version,kind,entity_id,revision,fingerprint,document) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(system,ruleset_version,sheet_version,kind,entity_id,revision) DO NOTHING",
        )
        .bind(
          meta.system,
          meta.rulesetVersion,
          meta.sheetVersion,
          meta.kind,
          meta.id,
          meta.revision,
          meta.fingerprint,
          canonicalD20Document(entity),
        )
        .run();
      const row = await primary()
        .prepare(
          "SELECT fingerprint FROM d20_catalog_entities WHERE system=? AND ruleset_version=? AND sheet_version=? AND kind=? AND entity_id=? AND revision=?",
        )
        .bind(
          meta.system,
          meta.rulesetVersion,
          meta.sheetVersion,
          meta.kind,
          meta.id,
          meta.revision,
        )
        .first<{ fingerprint: string }>();
      if (row?.fingerprint !== meta.fingerprint)
        throw new Error("Conflicting published entity revision");
      return meta;
    },
    async resolveMatch(
      raw: unknown,
      vectorId: string,
      trustedPin: unknown,
    ): Promise<D20Entity | null> {
      const m = vectorMetadataSchema.safeParse(raw);
      if (!m.success || m.data.fingerprint !== vectorId) return null;
      const meta = m.data;
      const wanted = d20EntityReferenceSchema.safeParse({
        kind: meta.kind,
        id: meta.id,
        revision: meta.revision,
        ruleset: trustedPin,
      });
      if (
        !wanted.success ||
        meta.system !== wanted.data.ruleset.system ||
        meta.rulesetVersion !== wanted.data.ruleset.rulesetVersion ||
        meta.sheetVersion !== wanted.data.ruleset.sheetVersion
      )
        return null;
      const row = await primary()
        .prepare(
          "SELECT document,fingerprint,revision FROM d20_catalog_entities WHERE system=? AND ruleset_version=? AND sheet_version=? AND kind=? AND entity_id=? ORDER BY revision DESC LIMIT 1",
        )
        .bind(meta.system, meta.rulesetVersion, meta.sheetVersion, meta.kind, meta.id)
        .first<{ document: string; fingerprint: string; revision: number }>();
      if (!row || row.revision !== meta.revision || row.fingerprint !== meta.fingerprint)
        return null;
      try {
        const entity = d20EntitySchema.parse(JSON.parse(row.document));
        const ref = entityReference(entity);
        if (
          entity.metadata.visibility !== "catalog" ||
          entity.kind === "character-sheet" ||
          ref.kind !== meta.kind ||
          ref.id !== meta.id ||
          ref.revision !== meta.revision ||
          ref.ruleset.system !== meta.system ||
          ref.ruleset.rulesetVersion !== meta.rulesetVersion ||
          ref.ruleset.sheetVersion !== meta.sheetVersion ||
          (meta.school !== undefined &&
            (!(entity.kind === "spell" || entity.kind === "power") ||
              entity.data.school !== meta.school)) ||
          (meta.subschool !== undefined &&
            (!(entity.kind === "spell" || entity.kind === "power") ||
              entity.data.subschool !== meta.subschool)) ||
          (entity.kind === "class" || entity.kind === "subclass"
            ? entity.data.category !== meta.classCategory ||
              entity.data.maximumClassLevel !== meta.maximumClassLevel
            : meta.classCategory !== undefined || meta.maximumClassLevel !== undefined) ||
          (await d20Fingerprint(entity)) !== meta.fingerprint
        )
          return null;
        return entity;
      } catch {
        return null;
      }
    },
  };
}
