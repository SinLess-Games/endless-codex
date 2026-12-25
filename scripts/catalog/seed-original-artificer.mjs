import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { getPlatformProxy } from "wrangler";
import { pin } from "./srd35-spells.mjs";
assert.deepEqual(process.argv.slice(2), ["--run-dev"]);
const require = createRequire(import.meta.url),
  { build } = createRequire(require.resolve("wrangler/package.json"))("esbuild");
const temp = await mkdtemp(join(tmpdir(), "ec-artificer-"));
let proxy;
try {
  const file = join(temp, "catalog.mjs");
  await build({
    stdin: {
      contents:
        'export {artificerDraftCatalog} from "./src/shared/rules-engine/original/artificer-design";export {d20EntitySchema} from "./src/shared/d20/entities";export {d20VectorMetadata,createD20CatalogStore} from "./src/worker/database/d20-catalog";export {entityEmbeddingText,entityNamespace,entitySearchFromEnv} from "./src/worker/lib/rules/entity-search";export {createPluginEmbedder} from "./src/worker/lib/rules/plugin-search";',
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
    artificerDraftCatalog,
    d20EntitySchema,
    d20VectorMetadata,
    createD20CatalogStore,
    entityEmbeddingText,
    entityNamespace,
    entitySearchFromEnv,
    createPluginEmbedder,
  } = await import("file://" + file);
  const parent = artificerDraftCatalog[0];
  const reagent = {
    schemaVersion: 1,
    id: "ec-artificer-reagent",
    revision: 1,
    ruleset: pin,
    kind: "equipment",
    name: "Artificer Reagent",
    summary: "Original magical extract reagent; one unit per reviewed extract.",
    metadata: { ...parent.metadata, tags: ["artificer", "original", "draft", "alchemy"] },
    data: { price: { amount: 5, denomination: "gp" }, stackable: true },
  };
  const catalog = { records: [...artificerDraftCatalog, reagent] };
  assert.ok(
    catalog.records.every(
      (r) => r.metadata.source.license === "original" && r.metadata.tags.includes("draft"),
    ),
  );
  const configPath = join(temp, "wrangler.json");
  await writeFile(
    configPath,
    JSON.stringify({
      name: "endless-codex-dev-original-artificer",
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
  const records = catalog.records.map((r) => d20EntitySchema.parse(r)),
    store = createD20CatalogStore(DB),
    embed = createPluginEmbedder(RULESET_EMBEDDINGS);
  const metas = await Promise.all(records.map(d20VectorMetadata));
  for (let i = 0; i < records.length; i += 16) {
    const batch = records.slice(i, i + 16),
      m = metas.slice(i, i + 16),
      vectors = await embed(batch.map(entityEmbeddingText));
    for (const e of batch) {
      await store.publish(e);
      if (e.id === "ec-artificer-reagent")
        await DB.batch([
          DB.prepare(
            "INSERT INTO items(id,name,description) VALUES(?,?,?) ON CONFLICT DO NOTHING",
          ).bind(e.id, e.name, e.summary),
          DB.prepare(
            "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES(?,?,?) ON CONFLICT DO NOTHING",
          ).bind(pin.system, 1, e.id),
          DB.prepare(
            "INSERT INTO ruleset_catalog_item_sources(system,ruleset_version,item_id,source_key) VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
          ).bind(pin.system, 1, e.id, e.metadata.source.key),
        ]);
    }
    await index.upsert(
      batch.map((e, j) => ({
        id: m[j].fingerprint,
        namespace: entityNamespace,
        metadata: m[j],
        values: vectors[j],
      })),
    );
    console.log("Accepted", Math.min(i + 16, records.length), "/", records.length);
  }
  for (let i = 0; i < records.length; i++)
    assert.ok(await store.resolveMatch(metas[i], metas[i].fingerprint, pin));
  console.log("Exact D1 verified", records.length, "original Artificer draft definitions");
  for (let i = 0; i < metas.length; i += 20) {
    const group = metas.slice(i, i + 20);
    for (let retry = 0; retry < 36; retry++) {
      const vs = await index.getByIds(group.map((m) => m.fingerprint));
      if (
        group.every((m) =>
          vs.some(
            (v) =>
              v.id === m.fingerprint &&
              v.metadata?.id === m.id &&
              v.metadata?.fingerprint === m.fingerprint &&
              v.metadata?.kind === m.kind &&
              v.metadata?.system === m.system &&
              v.metadata?.revision === m.revision &&
              v.metadata?.classCategory === m.classCategory &&
              v.metadata?.maximumClassLevel === m.maximumClassLevel,
          ),
        )
      )
        break;
      if (retry === 35) throw Error("Index readback pending");
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
  console.log("Exact Vectorize verified", records.length);
  const found = await entitySearchFromEnv(proxy.env).search(
    "Artificer base class Intelligence prepared casting bonus crafting feats level 20",
    pin,
    10,
  );
  assert.ok(
    found.some(
      (x) =>
        x.entity.id === "ec-artificer" &&
        x.entity.kind === "class" &&
        x.entity.data.maximumClassLevel === 20,
    ),
  );
  console.log("Semantic Artificer class lookup verified");
} finally {
  await proxy?.dispose();
  await rm(temp, { recursive: true, force: true });
}
