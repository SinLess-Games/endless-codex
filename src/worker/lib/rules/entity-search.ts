import { d20EntitySchema, d20PinSchema, type D20Entity } from "@/shared/d20/entities";
import { createD20CatalogStore, d20VectorMetadata } from "@/worker/database/d20-catalog";
import { createPluginEmbedder, pluginEmbeddingDimensions } from "./plugin-search";
import type { RulesetPin } from "@/shared/rules-engine/engine";

export const entityNamespace = "d20-catalog-v1";
type Embed = (text: string[]) => Promise<number[][]>;
type Index = Pick<Vectorize, "query"> & { upsert(vectors: VectorizeVector[]): Promise<unknown> };
type Store = ReturnType<typeof createD20CatalogStore>;

async function vector(embed: Embed, text: string) {
  const [value] = await embed([text]);
  if (!value || value.length !== pluginEmbeddingDimensions || !value.every(Number.isFinite))
    throw new Error("Entity embedding unavailable.");
  return value;
}
export function entityEmbeddingText(entity: D20Entity) {
  const spellTerms =
    entity.kind === "spell" || entity.kind === "power"
      ? [
          entity.data.school ?? "",
          entity.data.subschool ?? "",
          "level " + entity.data.level,
          ...(entity.data.traditions ?? []),
          ...(entity.data.descriptors ?? []),
          ...(entity.data.components ?? []),
          ...(entity.data.componentRequirements?.map((c) => c.kind) ?? []),
          ...(entity.data.traits ?? []),
          ...(entity.data.resolution?.effects.map((e) =>
            e.kind === "damage" ? e.kind + " " + e.damageType : e.kind,
          ) ?? []),
        ]
      : [];
  const classTerms =
    entity.kind === "class" || entity.kind === "subclass"
      ? [
          entity.data.category ?? "",
          ...(entity.data.keyAbilities ?? []),
          ...(entity.data.classSkills?.map((s) => s.id) ?? []),
          ...(entity.data.casting?.map((c) => c.tradition + " " + c.mode) ?? []),
          ...(entity.data.statisticProgressions
            ? Object.keys(entity.data.statisticProgressions)
            : []),
        ]
      : [];
  const craftingTerms = entity.extension?.dnd35CraftRecipe
    ? ["crafting recipe", "item creation"]
    : [];
  return [
    entity.kind,
    entity.name,
    ...spellTerms,
    ...classTerms,
    ...craftingTerms,
    entity.summary ?? "",
    ...entity.metadata.tags,
  ]
    .join(" ")
    .slice(0, 500);
}
export function createD20EntitySearch(store: Store, index: Index, embed: Embed) {
  return {
    // Operator-only; reviews and licensing precede publication. D1 is committed
    // first. If indexing fails, retry the same immutable revision.
    async publishAndIndex(raw: unknown) {
      const entity = d20EntitySchema.parse(raw);
      const metadata = await d20VectorMetadata(entity);
      await store.publish(entity);
      const text = entityEmbeddingText(entity);
      const values = await vector(embed, text);
      return index.upsert([
        { id: metadata.fingerprint, namespace: entityNamespace, metadata, values },
      ]);
    },
    async search(query: string, pin: RulesetPin, limit = 5) {
      const wanted = d20PinSchema.parse(pin);
      const text = query.trim();
      if (!text || text.length > 500 || !Number.isInteger(limit) || limit < 1 || limit > 10)
        throw new RangeError("Invalid entity search.");
      const matches = await index.query(await vector(embed, text), {
        namespace: entityNamespace,
        topK: 50,
        returnMetadata: "all",
        returnValues: false,
      });
      const seen = new Set<string>();
      const results: { entity: D20Entity; score: number }[] = [];
      for (const match of matches.matches) {
        if (seen.has(match.id) || !Number.isFinite(match.score)) continue;
        seen.add(match.id);
        const entity = await store.resolveMatch(match.metadata, match.id, wanted);
        if (entity) results.push({ entity, score: match.score });
        if (results.length >= limit) break;
      }
      return results;
    },
  };
}
export function entitySearchFromEnv(
  env: Pick<Env, "DB" | "RULESET_PLUGIN_INDEX" | "RULESET_EMBEDDINGS">,
) {
  if (!env.DB || !env.RULESET_PLUGIN_INDEX || !env.RULESET_EMBEDDINGS)
    throw new Error("Entity search is unavailable.");
  return createD20EntitySearch(
    createD20CatalogStore(env.DB),
    env.RULESET_PLUGIN_INDEX,
    createPluginEmbedder(env.RULESET_EMBEDDINGS),
  );
}
