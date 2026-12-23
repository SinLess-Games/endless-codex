import { sha256 } from "./artifact.mjs";

// A conservative automatic policy: exact migration and public-asset manifests
// must match the last accepted live baseline. Changes require separate review
// and a new independently verified baseline; do not infer safety from CI.
export function compatibilityManifest(files) {
  const assets = {};
  for (const [name, bytes] of files) {
    if (name.startsWith("client/") && !name.endsWith("/")) assets[name] = sha256(bytes);
  }
  const raw = files.get("endless_codex/release-migrations.sha256");
  if (!raw) throw new Error("Missing migration manifest.");
  const migrations = raw.toString("utf8").trim();
  if (
    !migrations ||
    !migrations
      .split("\n")
      .every((line) => /^[0-9a-f]{64} {2}migrations\/[A-Za-z0-9._-]+\.sql$/.test(line))
  )
    throw new Error("Invalid migration manifest.");
  return { assets, migrations };
}
export function compareCompatibility(previous, candidate) {
  if (!previous || !candidate) return { schema: false, assets: false };
  return {
    schema: previous.migrations === candidate.migrations,
    assets:
      Object.entries(previous.assets).every(([name, hash]) => candidate.assets[name] === hash) &&
      Object.entries(candidate.assets).every(([name, hash]) => previous.assets[name] === hash),
  };
}
