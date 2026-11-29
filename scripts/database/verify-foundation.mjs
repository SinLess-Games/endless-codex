import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const sql = readFileSync(new URL("../../migrations/0001_foundation.sql", import.meta.url), "utf8");
const db = new DatabaseSync(":memory:");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function rejects(run, label) {
  let rejected = false;
  try {
    run();
  } catch {
    rejected = true;
  }
  assert(rejected, label);
}

try {
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(sql);
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => row.name)
    .sort();

  const expected = [
    "campaign_members",
    "campaigns",
    "character_inventory",
    "characters",
    "items",
    "users",
  ];
  assert(JSON.stringify(tables) === JSON.stringify(expected), "Unexpected initial tables");
  assert(db.prepare("PRAGMA foreign_keys").get().foreign_keys === 1, "Foreign keys disabled");
  assert(db.prepare("PRAGMA foreign_key_check").all().length === 0, "Foreign-key check failed");

  rejects(
    () =>
      db
        .prepare("INSERT INTO characters (id, campaign_id, owner_id, name) VALUES (?, ?, ?, ?)")
        .run("orphan", "absent", "absent", "Orphan"),
    "Orphan character unexpectedly accepted",
  );

  db.prepare("INSERT INTO users (id, display_name) VALUES (?, ?)").run("u1", "Player");
  db.prepare("INSERT INTO campaigns (id, owner_id, name) VALUES (?, ?, ?)").run(
    "c1",
    "u1",
    "Campaign",
  );
  db.prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES (?, ?)").run("c1", "u1");
  rejects(
    () =>
      db
        .prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES (?, ?)")
        .run("c1", "u1"),
    "Duplicate membership unexpectedly accepted",
  );

  db.prepare("INSERT INTO characters (id, campaign_id, owner_id, name) VALUES (?, ?, ?, ?)").run(
    "ch1",
    "c1",
    "u1",
    "Character",
  );
  db.prepare("INSERT INTO items (id, name) VALUES (?, ?)").run("i1", "Sword");
  rejects(
    () =>
      db
        .prepare(
          "INSERT INTO character_inventory (id, character_id, item_id, quantity) VALUES (?, ?, ?, ?)",
        )
        .run("bad", "ch1", "i1", 0),
    "Zero inventory quantity unexpectedly accepted",
  );
  db.prepare(
    "INSERT INTO character_inventory (id, character_id, item_id, quantity) VALUES (?, ?, ?, ?)",
  ).run("inv1", "ch1", "i1", 2);

  rejects(
    () => db.prepare("DELETE FROM campaigns WHERE id = ?").run("c1"),
    "Hard deletion of a referenced campaign unexpectedly succeeded",
  );

  const activeInventorySql = `SELECT ci.id FROM character_inventory ci
     JOIN characters c ON ci.character_id = c.id
     JOIN campaigns p ON c.campaign_id = p.id
     WHERE c.deleted_at IS NULL AND p.deleted_at IS NULL`;
  assert(db.prepare(activeInventorySql).all().length === 1, "Active inventory missing");
  db.prepare("UPDATE campaigns SET deleted_at = ? WHERE id = ?").run(1000, "c1");
  assert(
    db.prepare(activeInventorySql).all().length === 0,
    "Soft-deleted campaign still exposes inventory",
  );
  assert(
    db.prepare("SELECT count(*) AS total FROM character_inventory").get().total === 1,
    "Soft delete destroyed inventory",
  );
  db.prepare("UPDATE campaigns SET deleted_at = NULL WHERE id = ?").run("c1");
  assert(
    db.prepare(activeInventorySql).all().length === 1,
    "Recovery did not restore inventory visibility",
  );
  db.prepare("UPDATE characters SET deleted_at = ? WHERE id = ?").run(1001, "ch1");
  assert(
    db.prepare(activeInventorySql).all().length === 0,
    "Soft-deleted character still exposes inventory",
  );
  assert(db.prepare("PRAGMA foreign_key_check").all().length === 0, "Foreign keys corrupted");

  process.stdout.write(
    "PASS: six tables, foreign keys, membership, inventory quantities, soft deletion and recovery (local SQLite)\\n",
  );
} finally {
  db.close();
}
