import { existsSync, readFileSync, readdirSync } from "node:fs";

const directory = new URL("../../migrations/", import.meta.url);
const journal = new URL("meta/_journal.json", directory);

/**
 * Wrangler owns migration application. Drizzle Kit owns schema generation.
 * Fail closed on missing, duplicated or untracked migration history.
 */
if (!existsSync(journal)) {
  throw new Error("Migration journal is missing; generation is blocked.");
}
const parsed = JSON.parse(readFileSync(journal, "utf8"));
if (
  parsed.dialect !== "sqlite" ||
  !Array.isArray(parsed.entries) ||
  parsed.entries[0]?.tag !== "0001_foundation" ||
  parsed.entries[0]?.idx !== 1
) {
  throw new Error("Invalid D1 migration baseline; generation is blocked.");
}
const tags = new Set();
let previous = 0;
for (const entry of parsed.entries) {
  if (
    !Number.isSafeInteger(entry.idx) ||
    entry.idx !== previous + 1 ||
    typeof entry.tag !== "string" ||
    !new RegExp("^" + String(entry.idx).padStart(4, "0") + "_[a-zA-Z0-9_-]+$").test(entry.tag) ||
    tags.has(entry.tag)
  ) {
    throw new Error("Invalid or duplicate migration journal entry.");
  }
  const snapshot = new URL(
    "meta/" + String(entry.idx).padStart(4, "0") + "_snapshot.json",
    directory,
  );
  if (!existsSync(new URL(entry.tag + ".sql", directory)) || !existsSync(snapshot)) {
    throw new Error("Migration SQL or snapshot missing for " + entry.tag);
  }
  tags.add(entry.tag);
  previous = entry.idx;
}
const sqlFiles = readdirSync(directory).filter((name) => name.endsWith(".sql"));
if (sqlFiles.length !== tags.size || sqlFiles.some((name) => !tags.has(name.slice(0, -4)))) {
  throw new Error("Untracked migration SQL; reconcile the journal before generating.");
}
