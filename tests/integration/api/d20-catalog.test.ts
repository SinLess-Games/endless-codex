import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  createD20CatalogStore,
  d20VectorMetadata,
  d20Fingerprint,
} from "@/worker/database/d20-catalog";
import {
  createD20EntitySearch,
  entityNamespace,
  entitySearchFromEnv,
} from "@/worker/lib/rules/entity-search";
import { d20EntitySchema } from "@/shared/d20/entities";
const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(
  require.resolve("wrangler/package.json"),
)("miniflare");
const pin = { system: "synthetic-d20", rulesetVersion: 1, sheetVersion: 1 };
const fixture = {
  schemaVersion: 1,
  kind: "equipment",
  id: "fixture",
  revision: 1,
  ruleset: pin,
  name: "Original test tool",
  metadata: {
    visibility: "catalog",
    tags: ["tool"],
    source: {
      key: "fixture",
      locator: "test authored",
      license: "original",
      attributionKey: "fixture",
    },
  },
  data: { weight: { amount: 1, unit: "lb" } },
};
describe("D20 authoritative metadata and semantic retrieval", () => {
  let mf: InstanceType<typeof Miniflare>, db: D1Database;
  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        host: "127.0.0.1",
        port: 0,
        cf: false,
        workers: [
          {
            name: "d20-catalog-test",
            modules: true,
            script: "export default {fetch(){return new Response('ok')}}",
            d1Databases: { DB: "d20-metadata-test" },
            outboundService: () => {
              throw new Error("Network forbidden");
            },
          },
        ],
      }),
    );
    db = await mf.getD1Database("DB");
    for (const sql of readFileSync(
      new URL("../../../migrations/0057_d20_catalog_entities.sql", import.meta.url),
      "utf8",
    ).split("--> statement-breakpoint"))
      await db.prepare(sql.trim()).run();
  });
  afterAll(async () => await mf?.dispose());
  it("joins vector metadata against immutable, latest D1 revision and exact campaign pin", async () => {
    const store = createD20CatalogStore(db);
    const first = await store.publish(fixture);
    expect(await store.publish({ ...fixture })).toEqual(first);
    await expect(store.publish({ ...fixture, name: "conflict" })).rejects.toThrow("Conflicting");
    expect(await store.resolveMatch(first, first.fingerprint, pin)).toEqual(fixture);
    expect(await d20Fingerprint(d20EntitySchema.parse(fixture))).toBe(first.fingerprint);
    for (const m of [
      { ...first, kind: "weapon" },
      { ...first, id: "unknown" },
      { ...first, revision: 2 },
      { ...first, system: "other" },
      { ...first, sheetVersion: 2 },
      { ...first, rulesetVersion: 2 },
      { ...first, visibility: "private" },
      null,
    ])
      expect(await store.resolveMatch(m, first.fingerprint, pin)).toBeNull();
    expect(await store.resolveMatch(first, "bad", pin)).toBeNull();
    expect(await store.resolveMatch(first, first.fingerprint, null)).toBeNull();
    expect(
      await store.resolveMatch(first, first.fingerprint, { ...pin, rulesetVersion: 2 }),
    ).toBeNull();
    const next = { ...fixture, revision: 2, name: "Updated original tool" };
    const second = await store.publish(next);
    expect(await store.resolveMatch(first, first.fingerprint, pin)).toBeNull();
    expect(await store.resolveMatch(second, second.fingerprint, pin)).toEqual(next);
    await db
      .prepare("UPDATE d20_catalog_entities SET document=? WHERE fingerprint=?")
      .bind(JSON.stringify({ ...next, name: "tampered" }), second.fingerprint)
      .run();
    expect(await store.resolveMatch(second, second.fingerprint, pin)).toBeNull();
    await db
      .prepare("UPDATE d20_catalog_entities SET document=? WHERE fingerprint=?")
      .bind(JSON.stringify({ ...next, revision: 3 }), second.fingerprint)
      .run();
    expect(await store.resolveMatch(second, second.fingerprint, pin)).toBeNull();
    await expect(
      store.publish({ ...fixture, metadata: { ...fixture.metadata, visibility: "private" } }),
    ).rejects.toThrow("Private");
    await expect(
      d20VectorMetadata(
        d20EntitySchema.parse({
          ...fixture,
          metadata: { ...fixture.metadata, visibility: "private" },
        }),
      ),
    ).rejects.toThrow("Private");
  });
  it("indexes only published metadata and returns authoritative rows, never vector text", async () => {
    const store = createD20CatalogStore(db);
    const doc = { ...fixture, id: "search-fixture" };
    const v = Array.from({ length: 1024 }, (_, i) => (i === 0 ? 1 : 0));
    const embed = vi.fn(async () => [v]);
    const upsert = vi.fn(async (_: VectorizeVector[]) => ({ mutationId: "fixture" }));
    const query = vi.fn(
      async (_: number[], __?: VectorizeQueryOptions): Promise<VectorizeMatches> => ({
        matches: [],
        count: 0,
      }),
    );
    const service = createD20EntitySearch(store, { upsert, query }, embed);
    await service.publishAndIndex(doc);
    const row = upsert.mock.calls[0][0][0];
    expect(row.namespace).toBe(entityNamespace);
    expect(row.id).toBe(await d20Fingerprint(d20EntitySchema.parse(doc)));
    expect(row.metadata).toMatchObject({
      id: doc.id,
      kind: "equipment",
      system: pin.system,
      rulesetVersion: 1,
      sheetVersion: 1,
      revision: 1,
      visibility: "catalog",
    });
    const valid = { id: row.id, score: 0.9, metadata: row.metadata };
    query.mockResolvedValue({
      count: 5,
      matches: [
        { ...valid, id: "unknown" },
        { ...valid, score: NaN },
        valid,
        valid,
        { ...valid, metadata: { ...row.metadata, name: "untrusted" } },
      ],
    });
    expect(await service.search("tool", pin, 1)).toEqual([{ entity: doc, score: 0.9 }]);
    expect(await service.search("tool", pin)).toEqual([{ entity: doc, score: 0.9 }]);
    expect(await service.search("tool", { ...pin, system: "other" })).toEqual([]);
    expect(query).toHaveBeenCalledWith(v, {
      namespace: entityNamespace,
      topK: 50,
      returnMetadata: "all",
      returnValues: false,
    });
    for (const [q, n] of [
      ["", 1],
      ["x".repeat(501), 1],
      ["x", 0],
      ["x", 1.1],
      ["x", 11],
    ] as const)
      await expect(service.search(q, pin, n)).rejects.toThrow(RangeError);
    embed.mockResolvedValueOnce([[1]]);
    await expect(service.search("tool", pin)).rejects.toThrow("embedding");
    await expect(
      service.publishAndIndex({ ...doc, metadata: { ...doc.metadata, visibility: "private" } }),
    ).rejects.toThrow("Private");
    expect(() => entitySearchFromEnv({ DB: db })).toThrow("unavailable");
    expect(
      entitySearchFromEnv({
        DB: db,
        RULESET_PLUGIN_INDEX: { upsert, query } as unknown as VectorizeIndex,
        RULESET_EMBEDDINGS: { run: vi.fn() } as unknown as Ai,
      }),
    ).toBeDefined();
  });
  it("joins class type, cap, exact references and searchable progression metadata", async () => {
    const store = createD20CatalogStore(db);
    const doc = {
      ...fixture,
      id: "class-fixture",
      kind: "class",
      name: "Original silver keeper",
      data: {
        category: "prestige",
        maximumClassLevel: 10,
        keyAbilities: ["wis"],
        casting: [{ tradition: "divine", ability: "wis", mode: "prepared", maximumRank: 5 }],
        progression: [{ level: 1, grants: [], statistics: { "base-attack": 1 } }],
      },
    };
    const embedded: string[] = [];
    const index = { upsert: vi.fn(async () => ({})), query: vi.fn() };
    const search = createD20EntitySearch(store, index, async (texts) => {
      embedded.push(...texts);
      return texts.map(() => Array(1024).fill(0.01));
    });
    await search.publishAndIndex(doc);
    expect(embedded[0]).toContain("prestige");
    expect(embedded[0]).toContain("divine prepared");
    const meta = await d20VectorMetadata(d20EntitySchema.parse(doc));
    expect(meta).toMatchObject({ classCategory: "prestige", maximumClassLevel: 10 });
    for (const bad of [
      { ...meta, classCategory: "base" },
      { ...meta, maximumClassLevel: 20 },
      { ...meta, classCategory: undefined },
    ])
      expect(await store.resolveMatch(bad, meta.fingerprint, pin)).toBeNull();
    index.query.mockResolvedValue({
      matches: [{ id: meta.fingerprint, score: 0.95, metadata: meta }],
    });
    expect(await search.search("divine prestige class", pin)).toEqual([
      { entity: doc, score: 0.95 },
    ]);
    expect(await search.search("divine prestige class", { ...pin, rulesetVersion: 2 })).toEqual([]);
  });
  it("indexes school and descriptors and resolves the complete typed spell by exact metadata", async () => {
    const spell = {
      ...fixture,
      kind: "spell",
      id: "spell-school-fixture",
      name: "Original magical fixture",
      data: {
        level: 2,
        school: "illusion",
        subschool: "glamer",
        descriptors: ["light"],
        traditions: ["arcane"],
        resolution: { effects: [{ kind: "special", mechanic: "fixture-effect" }] },
      },
    };
    const store = createD20CatalogStore(db);
    const embedded: string[] = [];
    const index = { upsert: vi.fn(async () => ({})), query: vi.fn() };
    const search = createD20EntitySearch(store, index, async (texts) => {
      embedded.push(...texts);
      return texts.map(() => Array(1024).fill(0.01));
    });
    await search.publishAndIndex(spell);
    expect(embedded[0]).toContain("illusion");
    expect(embedded[0]).toContain("glamer");
    expect(embedded[0]).toContain("light");
    const meta = await d20VectorMetadata(d20EntitySchema.parse(spell));
    expect(meta).toMatchObject({ school: "illusion", subschool: "glamer" });
    expect(
      await store.resolveMatch({ ...meta, school: "evocation" }, meta.fingerprint, pin),
    ).toBeNull();
    expect(
      await store.resolveMatch({ ...meta, subschool: "wrong" }, meta.fingerprint, pin),
    ).toBeNull();
    index.query.mockResolvedValue({
      matches: [{ id: meta.fingerprint, score: 0.9, metadata: meta }],
    });
    expect(await search.search("illusion", pin)).toEqual([{ entity: spell, score: 0.9 }]);
    expect(await search.search("illusion", { ...pin, rulesetVersion: 2 })).toEqual([]);
    const next = { ...spell, revision: 2, data: { ...spell.data, school: "evocation" } };
    await search.publishAndIndex(next);
    expect(await search.search("illusion", pin)).toEqual([]);
  });
});
