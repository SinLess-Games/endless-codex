import { variantFeats } from "./srd35-variant-feats.mjs";
import { importFeats } from "./srd35-feats.mjs";
// Operator-only, development-only, pinned-source import. Never invoked by CI.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { getPlatformProxy } from "wrangler";
import { pin } from "./srd35-spells.mjs";
const [rawMode, sourceDir] = process.argv.slice(2);
const variant = rawMode?.startsWith("--variant-");
const psionic = rawMode?.startsWith("--psionic-");
const mode = variant
  ? rawMode.replace("--variant-", "--")
  : psionic
    ? rawMode.replace("--psionic-", "--")
    : rawMode;
assert.ok(
  ["--validate", "--run-dev", "--verify-dev"].includes(mode) &&
    (variant ? process.argv.length === 3 : sourceDir && process.argv.length === 4),
);
const require = createRequire(import.meta.url),
  { build } = createRequire(require.resolve("wrangler/package.json"))("esbuild");
const temp = await mkdtemp(join(tmpdir(), "ec-srd35-feats-"));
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
  const raw = variant
    ? variantFeats()
    : importFeats(sourceDir).filter(
        (x) => !psionic || x.extension.srd35Source.file === "PsionicsFeats.md",
      );
  const query = variant
    ? "photosynthetic skin spelltouched"
    : psionic
      ? "psionic meditation psionic focus feat"
      : "power attack general feat";
  const expected = variant
    ? "srd35-variant-feat-photosynthetic-skin"
    : psionic
      ? "srd35-feat-psionic-meditation"
      : "srd35-feat-power-attack";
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
  console.log("Validated", rows.length, "unique licensed feat reference records.");
  if (mode === "--validate") process.exitCode = 0;
  else {
    const configPath = join(temp, "wrangler.json");
    await writeFile(
      configPath,
      JSON.stringify({
        name: "endless-codex-dev-feats-seed",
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
        "SELECT entity_id,revision,fingerprint FROM d20_catalog_entities WHERE system=? AND ruleset_version=1 AND sheet_version=1 AND kind='feat'",
        pin.system,
      ).all()
    ).results;
    const old = new Map(existing.map((r) => [r.entity_id + "@" + r.revision, r]));
    // Fail on any collision or newer definition; never overwrite a reviewed revision.
    for (const row of rows) {
      const prior = old.get(row.entity.id + "@" + row.entity.revision);
      if (prior && prior.fingerprint !== row.meta.fingerprint)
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
            "SELECT entity_id,fingerprint,document FROM d20_catalog_entities WHERE system=? AND ruleset_version=1 AND sheet_version=1 AND kind='feat' AND revision=? AND entity_id IN (SELECT value FROM json_each(?))",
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
    for (let i = 0; i < rows.length; i += 50) {
      const group = rows.slice(i, i + 50);
      const saved = (
        await q(
          "SELECT entity_id,fingerprint,document FROM d20_catalog_entities WHERE system=? AND ruleset_version=1 AND sheet_version=1 AND kind='feat' AND revision=1 AND entity_id IN (SELECT value FROM json_each(?))",
          pin.system,
          JSON.stringify(group.map((r) => r.entity.id)),
        ).all()
      ).results;
      for (const r of group)
        assert.ok(
          saved.some(
            (s) =>
              s.entity_id === r.entity.id &&
              s.fingerprint === r.meta.fingerprint &&
              s.document === r.document,
          ),
        );
    }
    console.log("Verified all", rows.length, "authoritative D1 records.");
    const search = entitySearchFromEnv(proxy.env);
    for (let attempt = 0; attempt < 36; attempt++) {
      const found = await search.search(query, pin);
      if (found.some((x) => x.entity.id === expected)) {
        assert.deepEqual(
          await search.search(query, {
            ...pin,
            rulesetVersion: 999,
          }),
          [],
        );
        console.log("Semantic search returned exact feat and rejected an unknown ruleset version.");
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
