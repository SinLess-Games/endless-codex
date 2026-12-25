import catalog from "@/shared/rules-engine/plugin-catalog.json";
import type { RulesetPin } from "@/shared/rules-engine/engine";

export const pluginEmbeddingModel = "@cf/baai/bge-large-en-v1.5";
export const pluginEmbeddingDimensions = 1024;
export const pluginNamespace = "ruleset-plugins-v1";
export type PluginMetadata = (typeof catalog)[number];
type Embed = (texts: string[]) => Promise<number[][]>;
type Index = Pick<Vectorize, "query"> & { upsert(vectors: VectorizeVector[]): Promise<unknown> };

export const pluginDocument = (metadata: PluginMetadata) => JSON.stringify(metadata);
export async function pluginVectorId(metadata: PluginMetadata) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(pluginDocument(metadata)),
  );
  // Vectorize IDs are limited to 64 bytes. The document digest invalidates
  // old vectors when implementation metadata changes.
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function createPluginEmbedder(ai: Ai): Embed {
  return async (texts) => {
    const output = await ai.run(pluginEmbeddingModel, { text: texts, pooling: "mean" });
    if (!("data" in output) || !output.data) throw new Error("Plugin embeddings unavailable.");
    return output.data;
  };
}

function validVector(vector: number[] | undefined): vector is number[] {
  return !!vector && vector.length === pluginEmbeddingDimensions && vector.every(Number.isFinite);
}

export function createPluginSearch(index: Index, embed: Embed) {
  return {
    // Operator-only invocation; do not expose an indexing HTTP endpoint.
    async indexCatalog() {
      const vectors = await embed(catalog.map(pluginDocument));
      if (vectors.length !== catalog.length || !vectors.every(validVector))
        throw new Error("Plugin embeddings unavailable.");
      return index.upsert(
        await Promise.all(
          catalog.map(async (metadata, i) => ({
            id: await pluginVectorId(metadata),
            namespace: pluginNamespace,
            values: vectors[i],
            metadata: {
              system: metadata.system,
              rulesetVersion: metadata.rulesetVersion,
              sheetVersion: metadata.sheetVersion,
              title: metadata.title,
              documentFingerprint: await pluginVectorId(metadata),
              embeddingModel: pluginEmbeddingModel,
            },
          })),
        ),
      );
    },
    // Internal AI retrieval tool. Input must be a rules lookup, not a private
    // conversation, character record, security data or other user information.
    async search(query: string, pin?: RulesetPin, limit = 5) {
      const text = query.trim();
      if (!text || text.length > 500 || !Number.isInteger(limit) || limit < 1 || limit > 10)
        throw new RangeError("Invalid plugin search.");
      const allowed = new Map(
        await Promise.all(
          catalog
            .filter(
              (entry) =>
                !pin ||
                (entry.system === pin.system &&
                  entry.rulesetVersion === pin.rulesetVersion &&
                  entry.sheetVersion === pin.sheetVersion),
            )
            .map(async (entry) => [await pluginVectorId(entry), entry] as const),
        ),
      );
      if (!allowed.size) return [];
      const [vector] = await embed([text]);
      if (!validVector(vector)) throw new Error("Plugin embeddings unavailable.");
      // Namespace narrows the index; local exact identity and content digest
      // independently reject stale, unknown, forged and incompatible matches.
      const matches = await index.query(vector, {
        namespace: pluginNamespace,
        topK: 100,
        returnMetadata: "none",
        returnValues: false,
      });
      const seen = new Set<string>();
      return matches.matches
        .flatMap((match) => {
          const metadata = allowed.get(match.id);
          if (!metadata || !Number.isFinite(match.score) || seen.has(match.id)) return [];
          seen.add(match.id);
          return [
            {
              metadata: JSON.parse(pluginDocument(metadata)) as PluginMetadata,
              score: match.score,
            },
          ];
        })
        .slice(0, limit);
    },
  };
}

// The future AI runtime imports this tool directly. No unauthenticated or
// unmetered public inference endpoint is introduced by the catalog milestone.
export async function searchRulesetPlugins(
  env: Pick<Env, "RULESET_EMBEDDINGS" | "RULESET_PLUGIN_INDEX">,
  query: string,
  pin?: RulesetPin,
) {
  if (!env.RULESET_EMBEDDINGS || !env.RULESET_PLUGIN_INDEX)
    throw new Error("Plugin search is unavailable.");
  return createPluginSearch(
    env.RULESET_PLUGIN_INDEX,
    createPluginEmbedder(env.RULESET_EMBEDDINGS),
  ).search(query, pin);
}
