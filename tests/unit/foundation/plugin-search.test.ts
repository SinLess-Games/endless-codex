import { describe, expect, it, vi } from "vitest";
import catalog from "@/shared/rules-engine/plugin-catalog.json";
import { dnd35Rules } from "@/shared/rules-engine/dnd35";
import { pathfinder2eRules } from "@/shared/rules-engine/pathfinder2e";
import {
  createPluginSearch,
  createPluginEmbedder,
  pluginDocument,
  pluginVectorId,
  pluginEmbeddingDimensions,
  pluginEmbeddingModel,
  pluginNamespace,
  searchRulesetPlugins,
} from "@/worker/lib/rules/plugin-search";

const vector = Array.from({ length: pluginEmbeddingDimensions }, (_, i) => (i === 0 ? 1 : 0));
const pin = dnd35Rules.pin;
const match = (id: string, score = 0.9) => ({
  id,
  score,
  metadata: { title: "untrusted remote data" },
});
function harness() {
  const embed = vi.fn(async (texts: string[]) => texts.map(() => vector));
  const upsert = vi.fn(async (_: VectorizeVector[]) => ({ mutationId: "synthetic" }));
  const query = vi.fn(
    async (_: number[], __?: VectorizeQueryOptions): Promise<VectorizeMatches> => ({
      matches: [],
      count: 0,
    }),
  );
  return { embed, upsert, query, service: createPluginSearch({ upsert, query }, embed) };
}
describe("versioned ruleset plugin retrieval", () => {
  it("catalog tracks exact installed adapters without claiming unsupported rules", async () => {
    expect(
      catalog.map(({ system, rulesetVersion, sheetVersion }) => ({
        system,
        rulesetVersion,
        sheetVersion,
      })),
    ).toEqual([pin, pathfinder2eRules.pin]);
    expect(catalog[1].limitations[0]).toContain("Does not yet calculate");
    expect(await pluginVectorId(catalog[0])).toMatch(/^[a-f0-9]{64}$/);
    expect(await pluginVectorId({ ...catalog[0], title: "changed" })).not.toBe(
      await pluginVectorId(catalog[0]),
    );
  });
  it("indexes only deterministic document versions in the reserved namespace", async () => {
    const h = harness();
    expect(await h.service.indexCatalog()).toEqual({ mutationId: "synthetic" });
    expect(h.embed).toHaveBeenCalledWith(catalog.map(pluginDocument));
    const batch = h.upsert.mock.calls[0][0];
    expect(batch.map((x) => x.id)).toEqual(await Promise.all(catalog.map(pluginVectorId)));
    expect(batch.every((x) => x.namespace === pluginNamespace && x.values.length === 1024)).toBe(
      true,
    );
    expect(batch[0].metadata).toMatchObject({
      system: pin.system,
      rulesetVersion: 1,
      sheetVersion: 1,
      embeddingModel: pluginEmbeddingModel,
    });
    expect(batch[0].metadata.documentFingerprint).toBe(await pluginVectorId(catalog[0]));
    expect(new TextEncoder().encode(JSON.stringify(batch[0].metadata)).length).toBeLessThan(1024);
    expect(h.embed.mock.calls[0][0][0]).toContain("Sorcerer");
    await h.service.indexCatalog();
    expect(h.upsert.mock.calls[1][0]).toEqual(batch);
  });
  it("rejects incomplete, malformed and wrong-dimension embeddings before writing", async () => {
    const h = harness();
    for (const bad of [[], [vector], [[1], [1]], [vector, vector.map(() => NaN)]]) {
      h.embed.mockResolvedValueOnce(bad);
      await expect(h.service.indexCatalog()).rejects.toThrow("embeddings unavailable");
    }
    expect(h.upsert).not.toHaveBeenCalled();
  });
  it("rejects stale, unknown, non-finite and duplicate matches and enforces exact pins", async () => {
    const h = harness();
    const [dnd, pf] = await Promise.all(catalog.map(pluginVectorId));
    const stale = await pluginVectorId({ ...catalog[0], description: "old" });
    h.query.mockResolvedValue({
      count: 6,
      matches: [
        match(pf),
        match(stale),
        match("unknown"),
        match(dnd, NaN),
        match(dnd, 0.7),
        match(dnd, 0.6),
      ],
    });
    const results = await h.service.search("  armor class  ", pin);
    expect(h.embed).toHaveBeenCalledWith(["armor class"]);
    expect(h.query).toHaveBeenCalledWith(vector, {
      namespace: pluginNamespace,
      topK: 100,
      returnMetadata: "none",
      returnValues: false,
    });
    expect(results).toEqual([{ metadata: catalog[0], score: 0.7 }]);
    expect(await h.service.search("armor class", undefined, 1)).toEqual([
      { metadata: catalog[1], score: 0.9 },
    ]);
    results[0].metadata.title = "modified";
    expect(catalog[0].title).not.toBe("modified");
  });
  it("bounds semantic search and never embeds unknown versions", async () => {
    const h = harness();
    for (const invalid of [" ", "x".repeat(501)])
      await expect(h.service.search(invalid)).rejects.toThrow(RangeError);
    for (const limit of [0, 11, 1.5])
      await expect(h.service.search("armor", undefined, limit)).rejects.toThrow(RangeError);
    expect(await h.service.search("armor", { ...pin, rulesetVersion: 2 })).toEqual([]);
    expect(h.embed).not.toHaveBeenCalled();
    h.embed.mockResolvedValueOnce([[1]]);
    await expect(h.service.search("armor")).rejects.toThrow("embeddings unavailable");
    expect(h.query).not.toHaveBeenCalled();
  });
  it("fails closed if missing bindings or inference returns no vector", async () => {
    await expect(searchRulesetPlugins({}, "armor")).rejects.toThrow("unavailable");
    const run = vi.fn().mockResolvedValue({ request_id: "async" });
    const ai = { run } as unknown as Ai;
    await expect(createPluginEmbedder(ai)(["armor"])).rejects.toThrow("unavailable");
    run.mockResolvedValueOnce({ data: [vector] });
    const h = harness();
    expect(
      await searchRulesetPlugins(
        {
          RULESET_EMBEDDINGS: ai,
          RULESET_PLUGIN_INDEX: { query: h.query } as unknown as Vectorize,
        },
        "armor",
        pin,
      ),
    ).toEqual([]);
    expect(run).toHaveBeenCalledWith(pluginEmbeddingModel, { text: ["armor"], pooling: "mean" });
  });
});
