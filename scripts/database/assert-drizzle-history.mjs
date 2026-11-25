import { existsSync, readFileSync } from "node:fs";

const migration = new URL("../../migrations/0001_foundation.sql", import.meta.url);
const journal = new URL("../../migrations/meta/_journal.json", import.meta.url);

/**
 * Until the manually authored first migration is reconciled with a Drizzle Kit
 * snapshot/journal, generating a new migration can duplicate all six tables.
 * Fail closed rather than create incompatible migration history.
 */
if (existsSync(migration)) {
  if (!existsSync(journal)) {
    throw new Error(
      "Migration baseline is not reconciled: migrations/meta/_journal.json is missing. " +
        "Compare a Drizzle-generated baseline against 0001_foundation.sql before running db:generate.",
    );
  }

  const parsed = JSON.parse(readFileSync(journal, "utf8"));
  if (!Array.isArray(parsed.entries) || parsed.entries.length === 0) {
    throw new Error("Migration baseline journal has no entries. Generation is blocked.");
  }

  const snapshots = [
    new URL("../../migrations/meta/0000_snapshot.json", import.meta.url),
    new URL("../../migrations/meta/0001_snapshot.json", import.meta.url),
  ];
  if (!snapshots.some((file) => existsSync(file))) {
    throw new Error(
      "Migration baseline snapshot is missing. Generation is blocked until Drizzle history is reconciled.",
    );
  }
}
