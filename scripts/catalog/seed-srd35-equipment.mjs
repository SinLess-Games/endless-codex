import { importEquipment } from "./srd35-equipment.mjs";
// Operator-only, development-only, pinned-source import. Never invoked by CI.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { getPlatformProxy } from "wrangler";
import { pin } from "./srd35-spells.mjs";
const [mode, sourceDir] = process.argv.slice(2);
assert.ok(
  ["--validate", "--run-dev", "--verify-dev"].includes(mode) &&
    sourceDir &&
    process.argv.length === 4,
);
const require = createRequire(import.meta.url),
  { build } = createRequire(require.resolve("wrangler/package.json"))("esbuild");
const temp = await mkdtemp(join(tmpdir(), "ec-srd35-equipment-"));
let proxy;
try {
  const file = join(temp, "catalog.mjs");
  await build({
    stdin: {
      contents:
        'export {d20EntitySchema} from "./src/shared/d20/entities";export {d20VectorMetadata,canonicalD20Document,createD20CatalogStore} from "./src/worker/database/d20-catalog";export {entityEmbeddingText,entityNamespace,entitySearchFromEnv} from "./src/worker/lib/rules/entity-search";export {createPluginEmbedder,pluginEmbeddingDimensions} from "./src/worker/lib/rules/plugin-search";',
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: file,
    logLevel: "silent",
    tsconfig: "tsconfig.worker.json",
  });
  const {
    d20EntitySchema,
    d20VectorMetadata,
    canonicalD20Document,
    entityEmbeddingText,
    entityNamespace,
    entitySearchFromEnv,
    createPluginEmbedder,
    pluginEmbeddingDimensions,
  } = await import("file://" + file);
  const raw = importEquipment(sourceDir);
  const rows = await Promise.all(
    raw.map(async (raw) => {
      const parsed = d20EntitySchema.safeParse(raw);
      if (!parsed.success) throw Error(raw.id + ": " + JSON.stringify(parsed.error.issues));
      const entity = parsed.data;
      return {
        entity,
        meta: await d20VectorMetadata(entity),
        document: canonicalD20Document(entity),
      };
    }),
  );
  console.log("Validated", rows.length, "unique licensed nonmagical equipment reference records.");
  if (mode === "--validate") process.exitCode = 0;
  else {
    const configPath = join(temp, "wrangler.json");
    await writeFile(
      configPath,
      JSON.stringify({
        name: "endless-codex-dev-equipment-seed",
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
    const db = proxy.env.DB,
      index = proxy.env.RULESET_PLUGIN_INDEX;
    assert.equal((await index.describe()).dimensions, pluginEmbeddingDimensions);
    const q = (sql, ...args) => db.prepare(sql).bind(...args);
    const existing = (
      await q(
        "SELECT entity_id,revision,fingerprint,document FROM d20_catalog_entities WHERE system=? AND ruleset_version=1 AND sheet_version=1 AND kind IN ('equipment','weapon','armor')",
        pin.system,
      ).all()
    ).results;
    const old = new Map(existing.map((r) => [r.entity_id + "@" + r.revision, r]));
    // Fail on any collision or newer definition; never overwrite a reviewed revision.
    for (const row of rows) {
      const prior = old.get(row.entity.id + "@" + row.entity.revision);
      if (prior && (prior.fingerprint !== row.meta.fingerprint || prior.document !== row.document))
        throw Error("Immutable catalog conflict: " + row.entity.id);
      if (
        mode !== "--verify-dev" &&
        existing.some((r) => r.entity_id === row.entity.id && r.revision > row.entity.revision)
      )
        throw Error("Newer catalog revision exists: " + row.entity.id);
    }
    if (mode === "--run-dev") {
      const embed = createPluginEmbedder(proxy.env.RULESET_EMBEDDINGS);
      for (let i = 0; i < rows.length; i += 16) {
        const batch = rows.slice(i, i + 16);
        await db.batch(
          batch.map(({ meta, document }) =>
            q(
              "INSERT INTO d20_catalog_entities(system,ruleset_version,sheet_version,kind,entity_id,revision,fingerprint,document) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(system,ruleset_version,sheet_version,kind,entity_id,revision) DO NOTHING",
              meta.system,
              meta.rulesetVersion,
              meta.sheetVersion,
              meta.kind,
              meta.id,
              meta.revision,
              meta.fingerprint,
              document,
            ),
          ),
        );
        const saved = (
          await q(
            "SELECT entity_id,fingerprint,document FROM d20_catalog_entities WHERE system=? AND ruleset_version=1 AND sheet_version=1 AND kind IN ('equipment','weapon','armor') AND revision=? AND entity_id IN (SELECT value FROM json_each(?))",
            pin.system,
            batch[0].entity.revision,
            JSON.stringify(batch.map((r) => r.entity.id)),
          ).all()
        ).results;
        assert.equal(saved.length, batch.length);
        for (const row of batch)
          assert.ok(
            saved.some(
              (s) =>
                s.entity_id === row.entity.id &&
                s.fingerprint === row.meta.fingerprint &&
                s.document === row.document,
            ),
          );
        const usable = batch.filter(
          (r) =>
            !r.entity.data.traits?.includes("reference-only") &&
            !r.entity.data.traits?.includes("add-on") &&
            !r.entity.data.traits?.includes("special-resolution"),
        );
        if (usable.length) {
          const ids = JSON.stringify(usable.map((r) => r.entity.id));
          const oldItems = (
            await q(
              "SELECT id,name FROM items WHERE id IN (SELECT value FROM json_each(?))",
              ids,
            ).all()
          ).results;
          if (
            oldItems.some(
              (item) => !usable.some((r) => r.entity.id === item.id && r.entity.name === item.name),
            )
          )
            throw Error("Inventory catalog collision");
          await db.batch(
            usable.flatMap((r) => [
              q(
                "INSERT INTO items(id,name,description) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING",
                r.entity.id,
                r.entity.name,
                r.entity.summary ?? null,
              ),
              q(
                "INSERT INTO ruleset_catalog_items(system,ruleset_version,item_id) VALUES(?,?,?) ON CONFLICT DO NOTHING",
                pin.system,
                1,
                r.entity.id,
              ),
              q(
                "INSERT INTO ruleset_catalog_item_sources(system,ruleset_version,item_id,source_key) VALUES(?,?,?,?) ON CONFLICT DO NOTHING",
                pin.system,
                1,
                r.entity.id,
                r.entity.metadata.source.key,
              ),
            ]),
          );
          const verified = (
            await q(
              "SELECT i.id,i.name,s.source_key FROM items i JOIN ruleset_catalog_item_sources s ON s.item_id=i.id AND s.system=? AND s.ruleset_version=1 WHERE i.id IN (SELECT value FROM json_each(?))",
              pin.system,
              ids,
            ).all()
          ).results;
          assert.equal(verified.length, usable.length);
          for (const r of usable)
            assert.ok(
              verified.some(
                (v) =>
                  v.id === r.entity.id &&
                  v.name === r.entity.name &&
                  v.source_key === r.entity.metadata.source.key,
              ),
            );
        }
        const vectors = await embed(batch.map((r) => entityEmbeddingText(r.entity)));
        assert.equal(vectors.length, batch.length);
        assert.ok(
          vectors.every((v) => v.length === pluginEmbeddingDimensions && v.every(Number.isFinite)),
        );
        await index.upsert(
          batch.map((r, j) => ({
            id: r.meta.fingerprint,
            namespace: entityNamespace,
            metadata: r.meta,
            values: vectors[j],
          })),
        );
        console.log(
          "D1 and Vectorize batch accepted:",
          Math.min(i + 16, rows.length),
          "/",
          rows.length,
        );
      }
    }
    const saved = (
      await q(
        "SELECT entity_id,fingerprint,document FROM d20_catalog_entities WHERE system=? AND ruleset_version=1 AND sheet_version=1 AND kind IN ('equipment','weapon','armor') AND revision=?",
        pin.system,
        rows[0].entity.revision,
      ).all()
    ).results;
    for (const r of rows)
      assert.ok(
        saved.some(
          (s) =>
            s.entity_id === r.entity.id &&
            s.fingerprint === r.meta.fingerprint &&
            s.document === r.document,
        ),
      );
    console.log("Verified all", rows.length, "authoritative D1 records.");
    const usable = rows.filter(
      (r) =>
        !r.entity.data.traits?.some((t) =>
          ["reference-only", "add-on", "special-resolution"].includes(t),
        ),
    );
    const registered = (
      await q(
        "SELECT item_id FROM ruleset_catalog_item_sources WHERE system=? AND ruleset_version=1 AND source_key='revised-srd-35-core-equipment'",
        pin.system,
      ).all()
    ).results;
    assert.equal(registered.length, usable.length);
    assert.ok(usable.every((r) => registered.some((x) => x.item_id === r.entity.id)));
    console.log(
      "Verified",
      usable.length,
      "ordinary entries registered for campaign inventory grant.",
    );

    const search = entitySearchFromEnv(proxy.env);
    for (let attempt = 0; attempt < 36; attempt++) {
      const found = await search.search("full plate heavy armor", pin);
      if (found.some((x) => x.entity.id === "srd35-armor-full-plate")) {
        assert.deepEqual(
          await search.search("full plate heavy armor", { ...pin, rulesetVersion: 999 }),
          [],
        );
        console.log(
          "Semantic search returned exact Full Plate and rejected an unknown ruleset version.",
        );
        break;
      }
      if (attempt === 35) throw Error("Vectorize indexing not visible yet");
      await new Promise((r) => setTimeout(r, 5000));
    }
    // Exact vector readback in small batches: count and metadata identity.
    for (let i = 0; i < rows.length; i += 20) {
      const group = rows.slice(i, i + 20);
      let verified = false;
      for (let attempt = 0; attempt < 36; attempt++) {
        const matches = await index.getByIds(group.map((r) => r.meta.fingerprint));
        if (
          group.every((r) =>
            matches.some(
              (m) =>
                m.id === r.meta.fingerprint &&
                m.metadata?.id === r.entity.id &&
                m.metadata?.kind === r.meta.kind &&
                m.metadata?.fingerprint === r.meta.fingerprint,
            ),
          )
        ) {
          verified = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 5000));
      }
      if (!verified) throw Error("Vector readback incomplete at " + i);
    }
    console.log("Verified all", rows.length, "Vectorize records by exact ID and metadata.");
  }
} finally {
  await proxy?.dispose();
  await rm(temp, { recursive: true, force: true });
}
