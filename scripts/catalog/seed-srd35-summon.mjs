import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { getPlatformProxy } from "wrangler";
import { importCoreSpells, pin } from "./srd35-spells.mjs";
const [mode, source] = process.argv.slice(2);
assert.ok(mode === "--run-dev" && source);
const require = createRequire(import.meta.url),
  { build } = createRequire(require.resolve("wrangler/package.json"))("esbuild");
const temp = await mkdtemp(join(tmpdir(), "ec-summon-"));
let proxy;
try {
  const file = join(temp, "catalog.mjs");
  await build({
    stdin: {
      contents:
        'export {d20EntitySchema} from "./src/shared/d20/entities";export {d20VectorMetadata,createD20CatalogStore} from "./src/worker/database/d20-catalog";export {entityEmbeddingText,entityNamespace,entitySearchFromEnv} from "./src/worker/lib/rules/entity-search";export {createPluginEmbedder} from "./src/worker/lib/rules/plugin-search";',
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: file,
    tsconfig: "tsconfig.worker.json",
    logLevel: "silent",
  });
  const {
    d20EntitySchema,
    d20VectorMetadata,
    createD20CatalogStore,
    entityEmbeddingText,
    entityNamespace,
    entitySearchFromEnv,
    createPluginEmbedder,
  } = await import("file://" + file);
  const ref = (kind, id, revision = 1) => ({ kind, id, revision, ruleset: pin });
  const wolf = {
    schemaVersion: 1,
    kind: "creature",
    id: "srd35-creature-wolf",
    revision: 1,
    ruleset: pin,
    name: "Wolf",
    summary: "Reviewed SRD animal statistics for summon encounter record.",
    metadata: {
      visibility: "catalog",
      tags: ["animal", "summon", "srd35"],
      source: {
        key: "hypertext-d20-srd-wolf",
        locator: "https://www.d20srd.org/srd/monsters/wolf.htm",
        license: "ogl-1.0a",
        attributionKey: "hypertext-d20-srd-nine-entry",
      },
    },
    data: {
      level: 2,
      size: "medium",
      type: "animal",
      hitPoints: 13,
      armorClass: 14,
      abilities: {
        str: { score: 13 },
        dex: { score: 15 },
        con: { score: 15 },
        int: { score: 2 },
        wis: { score: 12 },
        cha: { score: 6 },
      },
    },
    extension: { srd35Source: { mechanicsStatus: "summon-record-only", reviewedOn: "2026-12-25" } },
  };
  const base = importCoreSpells(source).find(
    (r) => r.id === "summon-nature-s-ally-i" || r.id === "summon-natures-ally-i",
  );
  assert.ok(base);
  assert.equal(base.data.school, "conjuration");
  assert.equal(base.data.subschool, "summoning");
  const spell = {
    ...base,
    revision: 2,
    data: {
      ...base.data,
      componentRequirements: [
        { kind: "verbal" },
        { kind: "somatic" },
        { kind: "divine-focus", item: ref("equipment", "srd35-equipment-holly-and-mistletoe") },
      ],
      targeting: { mode: "self", maximumTargets: 1 },
      casting: { action: "full-round" },
      persistence: { mode: "timed", duration: { value: 100, unit: "round" } },
      resolution: {
        resistance: false,
        effects: [{ kind: "summon", creature: ref("creature", wolf.id), quantity: 1 }],
      },
    },
    extension: {
      srd35Source: {
        ...base.extension.srd35Source,
        mechanicsStatus: "reviewed-wolf-only-pending-round-summon",
      },
    },
  };
  const configPath = join(temp, "wrangler.json");
  await writeFile(
    configPath,
    JSON.stringify({
      name: "endless-codex-dev-summon",
      compatibility_date: "2025-10-08",
      workers_dev: false,
      preview_urls: false,
      d1_databases: [
        {
          binding: "DB",
          database_name: "endless-codex-dev",
          database_id: "6e61d5e3-a4b6-44da-8db0-e3bc963ee595",
          remote: true,
        },
      ],
      ai: { binding: "RULESET_EMBEDDINGS", remote: true },
      vectorize: [
        {
          binding: "RULESET_PLUGIN_INDEX",
          index_name: "endless-codex-dev-embeddings",
          remote: true,
        },
      ],
    }),
    { mode: 0o600 },
  );
  proxy = await getPlatformProxy({
    configPath,
    envFiles: [],
    persist: false,
    remoteBindings: true,
  });
  const { DB, RULESET_PLUGIN_INDEX: index, RULESET_EMBEDDINGS } = proxy.env;
  const focus = await DB.prepare("SELECT id FROM items WHERE id=?")
    .bind("srd35-equipment-holly-and-mistletoe")
    .first();
  assert.ok(focus, "Missing exact focus inventory item");
  const records = [wolf, spell].map((r) => d20EntitySchema.parse(r));
  const store = createD20CatalogStore(DB);
  for (const e of records) await store.publish(e);
  const metas = await Promise.all(records.map(d20VectorMetadata)),
    vectors = await createPluginEmbedder(RULESET_EMBEDDINGS)(records.map(entityEmbeddingText));
  await index.upsert(
    records.map((e, i) => ({
      id: metas[i].fingerprint,
      namespace: entityNamespace,
      metadata: metas[i],
      values: vectors[i],
    })),
  );
  for (let i = 0; i < records.length; i++)
    assert.ok(await store.resolveMatch(metas[i], metas[i].fingerprint, pin));
  console.log("Verified wolf and Summon Nature's Ally I D1 definitions", spell.id);
  for (let i = 0; i < 36; i++) {
    const vs = await index.getByIds(metas.map((m) => m.fingerprint));
    if (
      metas.every((m) =>
        vs.some(
          (v) =>
            v.id === m.fingerprint &&
            v.metadata?.id === m.id &&
            v.metadata?.fingerprint === m.fingerprint,
        ),
      )
    ) {
      console.log("Verified both exact Vectorize records.");
      break;
    }
    if (i === 35) throw Error("Index pending");
    await new Promise((r) => setTimeout(r, 5000));
  }
  const found = await entitySearchFromEnv(proxy.env).search("Summon Nature Ally I wolf", pin);
  console.log(
    "Semantic recall",
    found.some((x) => x.entity.id === spell.id),
  );
} finally {
  await proxy?.dispose();
  await rm(temp, { recursive: true, force: true });
}
