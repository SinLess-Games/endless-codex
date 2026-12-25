// Explicit operator-only development indexing and readback; never called by CI.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { getPlatformProxy } from "wrangler";
import process from "node:process";

assert.ok(["--run-dev", "--verify-dev"].includes(process.argv[2]) && process.argv.length === 3);
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler/package.json"))("esbuild");
const temp = await mkdtemp(join(tmpdir(), "ec-plugin-index-"));
let proxy;
try {
  const configPath = join(temp, "wrangler.json");
  await writeFile(
    configPath,
    JSON.stringify({
      name: "endless-codex-dev-plugin-index",
      compatibility_date: "2025-10-08",
      workers_dev: false,
      preview_urls: false,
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
  const file = join(temp, "plugin-search.mjs");
  await build({
    entryPoints: ["src/worker/lib/rules/plugin-search.ts"],
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: file,
    logLevel: "silent",
  });
  const { createPluginSearch, createPluginEmbedder, searchRulesetPlugins } = await import(
    "file://" + file
  );
  proxy = await getPlatformProxy({
    configPath,
    envFiles: [],
    persist: false,
    remoteBindings: true,
  });
  const { RULESET_PLUGIN_INDEX, RULESET_EMBEDDINGS } = proxy.env;
  assert.equal((await RULESET_PLUGIN_INDEX.describe()).dimensions, 1024);
  const search = createPluginSearch(RULESET_PLUGIN_INDEX, createPluginEmbedder(RULESET_EMBEDDINGS));
  if (process.argv[2] === "--run-dev") {
    const mutation = await search.indexCatalog();
    console.log("Development plugin metadata upsert accepted:", mutation.mutationId);
  }
  for (let attempt = 0; attempt < 24; attempt++) {
    const results = await searchRulesetPlugins(
      proxy.env,
      "Dungeons and Dragons 3.5 armor class and saving throws",
    );
    if (results.length === 2) {
      assert.equal(results[0].metadata.system, "dnd-3.5");
      const pf = await searchRulesetPlugins(
        proxy.env,
        "Pathfinder second edition recorded ability modifiers",
        { system: "pathfinder-2e-remaster", rulesetVersion: 1, sheetVersion: 1 },
      );
      assert.equal(pf.length, 1);
      assert.equal(pf[0].metadata.system, "pathfinder-2e-remaster");
      const unknown = await searchRulesetPlugins(proxy.env, "armor", {
        system: "dnd-3.5",
        rulesetVersion: 999,
        sheetVersion: 1,
      });
      assert.deepEqual(unknown, []);
      console.log(
        "Verified live semantic ranking, both exact plugin versions and unknown-version rejection.",
      );
      break;
    }
    if (attempt === 23) throw new Error("Vectorize mutation not yet visible.");
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
} finally {
  await proxy?.dispose();
  await rm(temp, { recursive: true, force: true });
}
