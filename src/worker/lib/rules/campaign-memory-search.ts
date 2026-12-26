import type { CampaignMemory } from "@/shared/schemas/campaign-memory";
import { createCampaignMemoryStore } from "@/worker/database/campaign-memory";
import { hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import { createPluginEmbedder, pluginEmbeddingDimensions } from "./plugin-search";
type Store = ReturnType<typeof createCampaignMemoryStore>;
type Index = Pick<Vectorize, "query"> & { upsert(vectors: VectorizeVector[]): Promise<unknown> };
type Embed = (texts: string[]) => Promise<number[][]>;
// Hash the campaign and audience so separate namespaces cannot collide with
// the public rules catalog or one another, and do not disclose campaign names.
export const memoryNamespace = (campaignId: string, audience: string) =>
  hashOpaqueAuthToken(JSON.stringify(["campaign-memory-v1", campaignId, audience]));
async function vector(embed: Embed, text: string) {
  const [v] = await embed([text]);
  if (!v || v.length !== pluginEmbeddingDimensions || !v.every(Number.isFinite))
    throw new Error("Memory embedding unavailable.");
  return v;
}
export function createCampaignMemorySearch(store: Store, index: Index, embed: Embed) {
  return {
    async indexNext(now: Date) {
      const memory = await store.pending(now);
      if (!memory) return false;
      const values = await vector(
        embed,
        [memory.kind, memory.title, memory.summary].join(" ").slice(0, 500),
      );
      await index.upsert([
        {
          id: memory.fingerprint,
          namespace: await memoryNamespace(memory.campaignId, memory.audience),
          values,
          metadata: {
            fingerprint: memory.fingerprint,
            sequence: memory.sequence,
            branch: memory.branch,
          },
        },
      ]);
      await store.markIndexed(memory, now);
      return true;
    },
    async recall(
      token: string,
      campaignId: string,
      query: string,
      now: Date,
      limit = 8,
      partyOnly = false,
    ) {
      const text = query.trim();
      if (!text || text.length > 500 || !Number.isInteger(limit) || limit < 1 || limit > 10)
        throw new RangeError("Invalid memory query.");
      const access = await store.authorized(token, campaignId, now);
      if (!access) return null;
      const values = await vector(embed, text);
      const groups = access.owner && !partyOnly ? ["party", "owner"] : ["party"];
      const matches = (
        await Promise.all(
          groups.map(
            async (audience) =>
              (
                await index.query(values, {
                  namespace: await memoryNamespace(campaignId, audience),
                  topK: 20,
                  returnMetadata: "all",
                  returnValues: false,
                })
              ).matches,
          ),
        )
      ).flat();
      const candidates = matches
        .filter(
          (m) =>
            Number.isFinite(m.score) &&
            m.id === m.metadata?.fingerprint &&
            typeof m.metadata?.sequence === "number" &&
            typeof m.metadata?.branch === "number",
        )
        .sort((a, b) => b.score - a.score);
      const rows = await store.list(
        token,
        campaignId,
        new Date(Math.max(now.getTime(), Date.now())),
        candidates.map((m) => m.id),
      );
      const known = new Map((rows ?? []).map((m) => [m.fingerprint, m]));
      const seen = new Set<string>();
      const result: { memory: CampaignMemory; score: number }[] = [];
      for (const match of candidates) {
        const memory = known.get(match.id);
        if (
          !memory ||
          (partyOnly && memory.audience !== "party") ||
          seen.has(match.id) ||
          memory.sequence !== match.metadata?.sequence ||
          memory.branch !== match.metadata?.branch
        )
          continue;
        seen.add(match.id);
        result.push({ memory, score: match.score });
        if (result.length === limit) break;
      }
      // A final fresh access check prevents an empty result from masking revocation.
      return (await store.authorized(
        token,
        campaignId,
        new Date(Math.max(now.getTime(), Date.now())),
      ))
        ? result
        : null;
    },
  };
}
export function campaignMemorySearchFromEnv(
  env: Pick<Env, "DB" | "RULESET_PLUGIN_INDEX" | "RULESET_EMBEDDINGS">,
) {
  if (!env.DB || !env.RULESET_PLUGIN_INDEX || !env.RULESET_EMBEDDINGS)
    throw new Error("Campaign memory search unavailable.");
  return createCampaignMemorySearch(
    createCampaignMemoryStore(env.DB),
    env.RULESET_PLUGIN_INDEX,
    createPluginEmbedder(env.RULESET_EMBEDDINGS),
  );
}
