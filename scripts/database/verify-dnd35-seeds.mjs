import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import process from "node:process";
import {
  dnd35SeedGroupOrder,
  dnd35SeedManifest,
  loadDnd35Seeds,
  missingUpstreamDnd35Groups,
} from "../../src/worker/database/seeds/dnd_3.5/index.ts";

const args = process.argv.slice(2);
if (args.length > 1)
  throw new Error(
    "Usage: node scripts/database/verify-dnd35-seeds.mjs [upstream seeds/dnd3-5 folder]",
  );
const upstream = args[0] ? resolve(args[0]) : null;
const seen = new Set();
const groups = new Set();
for await (const seed of loadDnd35Seeds()) {
  assert.match(seed.sourcePath, /^[a-z0-9-]+\/[a-z0-9_.-]+\.sql$/);
  assert(!seen.has(seed.sourcePath), "Repeated seed path: " + seed.sourcePath);
  seen.add(seed.sourcePath);
  groups.add(seed.sourcePath.split("/")[0]);
  const data = Buffer.from(seed.sql, "utf8");
  assert.equal(createHash("sha256").update(data).digest("hex"), seed.sha256, seed.sourcePath);
  if (upstream)
    assert(data.equals(await readFile(join(upstream, seed.sourcePath))), seed.sourcePath);
}

assert.equal(seen.size, dnd35SeedManifest.length);
assert.deepEqual([...groups], [...dnd35SeedGroupOrder]);
let notes = 0;
if (upstream) {
  const all = [];
  for (const dir of await readdir(upstream, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    for (const name of await readdir(join(upstream, dir.name))) {
      if (name.endsWith(".sql")) all.push(dir.name + "/" + name);
      if (name === "README.md") {
        const source = await readFile(join(upstream, dir.name, name));
        const local = await readFile(
          new URL(
            "../../src/worker/database/seeds/dnd_3.5/" + dir.name + "/" + name,
            import.meta.url,
          ),
        );
        assert(source.equals(local), "Pack notes changed: " + dir.name);
        notes++;
      }
    }
  }
  assert.deepEqual([...seen].sort(), all.sort(), "Seed conversion is not exhaustive");
}
console.log("Verified " + seen.size + " D&D 3.5 seed modules across " + groups.size + " groups.");
if (upstream) console.log("All source SQL and " + notes + " pack notes match byte-for-byte.");
if (missingUpstreamDnd35Groups.length)
  console.log(
    "Declared upstream groups with no directory: " + missingUpstreamDnd35Groups.join(", "),
  );
