import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const migrationPath = fileURLToPath(
  new URL("../../../migrations/0001_foundation.sql", import.meta.url),
);

const openDatabases: DatabaseSync[] = [];

function database(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  db.exec(readFileSync(migrationPath, "utf8"));
  openDatabases.push(db);
  return db;
}

afterEach(() => {
  for (const db of openDatabases.splice(0)) db.close();
});

function insertBaseRecords(db: DatabaseSync) {
  db.prepare("INSERT INTO users (id, display_name) VALUES (?, ?)").run("u1", "Player");
  db.prepare("INSERT INTO campaigns (id, owner_id, name) VALUES (?, ?, ?)").run(
    "c1",
    "u1",
    "Campaign",
  );
  db.prepare(
    "INSERT INTO characters (id, campaign_id, owner_id, name) VALUES (?, ?, ?, ?)",
  ).run("ch1", "c1", "u1", "Hero");
}

describe("Phase 2.7 local D1 migration constraints", () => {
  it("creates the six foundational tables and preserves ownership foreign keys", () => {
    const db = database();
    const tableRows = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string }[];

    expect(tableRows.map((row) => row.name).sort()).toEqual([
      "campaign_members",
      "campaigns",
      "character_inventory",
      "characters",
      "items",
      "users",
    ]);

    expect(() =>
      db
        .prepare(
          "INSERT INTO characters (id, campaign_id, owner_id, name) VALUES (?, ?, ?, ?)",
        )
        .run("orphan", "missing", "missing", "Character"),
    ).toThrow();
  });

  it("enforces single-campaign character ownership and unique membership", () => {
    const db = database();
    insertBaseRecords(db);
    db.prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES (?, ?)").run(
      "c1",
      "u1",
    );
    expect(() =>
      db
        .prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES (?, ?)")
        .run("c1", "u1"),
    ).toThrow();
    expect(() => db.prepare("DELETE FROM campaigns WHERE id = ?").run("c1")).toThrow();

    const rows = db.prepare("SELECT campaign_id FROM characters WHERE id = ?").all("ch1");
    expect(rows).toEqual([{ campaign_id: "c1" }]);
  });

  it("rejects invalid inventory quantities and preserves data on soft delete", () => {
    const db = database();
    insertBaseRecords(db);
    db.prepare("INSERT INTO items (id, name) VALUES (?, ?)").run("item-1", "Item");
    expect(() =>
      db
        .prepare(
          "INSERT INTO character_inventory (id, character_id, item_id, quantity) VALUES (?, ?, ?, ?)",
        )
        .run("bad", "ch1", "item-1", 0),
    ).toThrow();

    db.prepare(
      "INSERT INTO character_inventory (id, character_id, item_id, quantity) VALUES (?, ?, ?, ?)",
    ).run("inv-1", "ch1", "item-1", 2);
    db.prepare("UPDATE campaigns SET deleted_at = ? WHERE id = ?").run(1000, "c1");

    const activeInventory = db
      .prepare(
        `SELECT ci.id FROM character_inventory ci
         JOIN characters c ON ci.character_id = c.id
         JOIN campaigns p ON c.campaign_id = p.id
         WHERE ci.character_id = ? AND c.deleted_at IS NULL AND p.deleted_at IS NULL`,
      )
      .all("ch1");
    expect(activeInventory).toEqual([]);
    expect(
      db.prepare("SELECT count(*) AS total FROM character_inventory").get(),
    ).toEqual({ total: 1 });
  });
});
