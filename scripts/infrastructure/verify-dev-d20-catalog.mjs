// Live development only: synthetic catalog entry, verified semantic join, exact cleanup.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { getPlatformProxy } from "wrangler";
import process from "node:process";
assert.ok(["--run-dev", "--run-dev-class"].includes(process.argv[2]) && process.argv.length === 3);
const classMode = process.argv[2] === "--run-dev-class";
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler/package.json"))("esbuild");
const temp = await mkdtemp(join(tmpdir(), "ec-d20-catalog-live-"));
let proxy, fingerprint;
const id = "synthetic-" + randomUUID(),
  pin = { system: "dnd-3.5", rulesetVersion: 1, sheetVersion: 1 };
const spellFixture = {
  schemaVersion: 1,
  kind: "spell",
  id,
  revision: 1,
  ruleset: pin,
  name: "Synthetic silver orchard illusion",
  summary: "Original invented visual spell fixture for D20 metadata matching.",
  metadata: {
    visibility: "catalog",
    tags: ["synthetic"],
    source: {
      key: "fixture",
      locator: "Original temporary development verification",
      license: "original",
      attributionKey: "fixture",
    },
  },
  data: {
    level: 2,
    school: "illusion",
    subschool: "glamer",
    descriptors: ["light"],
    traditions: ["arcane"],
    components: ["verbal", "somatic"],
    componentRequirements: [{ kind: "verbal" }, { kind: "somatic" }],
    resolution: { effects: [{ kind: "special", mechanic: "synthetic-image" }] },
  },
};
const entity = classMode
  ? {
      ...spellFixture,
      kind: "class",
      name: "Synthetic silver orchard keeper",
      summary: "Original invented prestige class fixture for D20 metadata matching.",
      data: {
        category: "prestige",
        maximumClassLevel: 10,
        keyAbilities: ["wis"],
        casting: [{ tradition: "divine", ability: "wis", mode: "prepared", maximumRank: 5 }],
        progression: [{ level: 1, grants: [], statistics: { "base-attack": 1 } }],
      },
    }
  : spellFixture;
const query = classMode
  ? "synthetic silver orchard keeper prestige divine prepared"
  : "silver orchard illusion glamer";

try {
  const configPath = join(temp, "wrangler.json");
  await writeFile(
    configPath,
    JSON.stringify({
      name: "endless-codex-dev-d20-metadata-test",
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
  const file = join(temp, "entity-search.mjs");
  await build({
    entryPoints: ["src/worker/lib/rules/entity-search.ts"],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: file,
    logLevel: "silent",
    tsconfig: "tsconfig.worker.json",
  });
  const { entitySearchFromEnv } = await import("file://" + file);
  proxy = await getPlatformProxy({
    configPath,
    envFiles: [],
    persist: false,
    remoteBindings: true,
  });
  const env = proxy.env;
  const search = entitySearchFromEnv(env);
  const mutation = await search.publishAndIndex(entity);
  const row = await env.DB.prepare(
    "SELECT fingerprint FROM d20_catalog_entities WHERE system=? AND ruleset_version=1 AND sheet_version=1 AND kind=? AND entity_id=? AND revision=1",
  )
    .bind(pin.system, entity.kind, id)
    .first();
  assert.match(row.fingerprint, /^[a-f0-9]{64}$/);
  fingerprint = row.fingerprint;
  console.log("Development D1 and Vectorize publication accepted", mutation.mutationId);
  for (let attempt = 0; attempt < 36; attempt++) {
    const found = await search.search(query, pin);
    if (found.some((x) => x.entity.id === id)) {
      assert.deepEqual(found.find((x) => x.entity.id === id).entity, entity);
      assert.ok(
        !(
          await search.search(query, {
            ...pin,
            system: "pathfinder-2e-remaster",
          })
        ).some((x) => x.entity.id === id),
      );
      console.log(
        "Verified actual Vectorize metadata joins authoritative D1 entity and rejects different ruleset.",
      );
      break;
    }
    if (attempt === 35) throw new Error("Index mutation not visible yet.");
    await new Promise((r) => setTimeout(r, 5000));
  }
} finally {
  try {
    if (proxy) {
      const db = proxy.env.DB;
      const row = await db
        .prepare(
          "SELECT fingerprint FROM d20_catalog_entities WHERE system=? AND ruleset_version=1 AND sheet_version=1 AND kind=? AND entity_id=? AND revision=1",
        )
        .bind(pin.system, entity.kind, id)
        .first();
      fingerprint ??= row?.fingerprint;
      if (fingerprint) {
        await db
          .prepare(
            "DELETE FROM d20_catalog_entities WHERE system=? AND ruleset_version=1 AND sheet_version=1 AND kind=? AND entity_id=? AND revision=1 AND fingerprint=?",
          )
          .bind(pin.system, entity.kind, id, fingerprint)
          .run();
        await proxy.env.RULESET_PLUGIN_INDEX.deleteByIds([fingerprint]);
        const count = await db
          .prepare("SELECT count(*) AS count FROM d20_catalog_entities WHERE entity_id=?")
          .bind(id)
          .first();
        assert.equal(count.count, 0);
        console.log(
          "Removed exact synthetic database record, vector deletion accepted:",
          fingerprint,
        );
      }
    }
  } finally {
    await proxy?.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}
