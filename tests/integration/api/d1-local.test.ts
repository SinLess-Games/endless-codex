import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDatabase } from "@/worker/database/connection";
import { createFeatureFlagRepository } from "@/worker/database/feature-flags";
import { createRepositories } from "@/worker/database/repositories";
import { createApp } from "@/worker/app";

// The pinned Wrangler dependency supplies the local workerd/D1 emulator.
// No production ID, credentials, persistent database, or outbound calls.
const require = createRequire(import.meta.url);
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const { Miniflare, convertV4MiniflareOptions } = wranglerRequire("miniflare");
const migration = readFileSync(
  new URL("../../../migrations/0001_foundation.sql", import.meta.url),
  "utf8",
);
const statements = migration
  .replace(/^--.*$/gm, "")
  .split(";")
  .map((sql) => sql.trim())
  .filter(Boolean);

describe("Phase 2.7 real local D1 repository integration", () => {
  let mf: InstanceType<typeof Miniflare>;
  let binding: D1Database;
  let isolated: D1Database;

  beforeAll(async () => {
    mf = new Miniflare(
      convertV4MiniflareOptions({
        host: "127.0.0.1",
        port: 0,
        cf: false,
        workers: [
          {
            name: "d1-foundation-test",
            modules: true,
            script: "export default { fetch() { return new Response('local test'); } }",
            compatibilityDate: "2025-10-08",
            compatibilityFlags: ["nodejs_compat", "enable_request_signal"],
            d1Databases: { DB: "foundation-test", ISOLATED: "foundation-isolated" },
            outboundService: () => {
              throw new Error("Outbound network forbidden");
            },
          },
        ],
      }),
    );
    binding = await mf.getD1Database("DB");
    isolated = await mf.getD1Database("ISOLATED");
    await binding.batch(statements.map((sql) => binding.prepare(sql)));
    await binding.exec(
      readFileSync(
        new URL("../../../migrations/0002_feature_flags.sql", import.meta.url),
        "utf8",
      ).replace(/\s+/g, " "),
    );
  }, 30_000);

  afterAll(async () => {
    await mf?.dispose();
  });

  it("persists flag changes and audit history, rejects stale edits and concurrent writes", async () => {
    await binding
      .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
      .bind("flag-actor", "Test administrator")
      .run();
    const repo = createFeatureFlagRepository(createDatabase(binding));
    expect(await repo.read("billing")).toEqual({ key: "billing", enabled: false, revision: 0 });
    const change = {
      key: "billing" as const,
      enabled: true,
      expectedRevision: 0,
      reason: "Release review",
    };
    const writes = await Promise.all([
      repo.append(change, "flag-actor"),
      repo.append(change, "flag-actor"),
    ]);
    expect(writes.filter(Boolean)).toHaveLength(1);
    expect(await repo.read("billing")).toEqual({ key: "billing", enabled: true, revision: 1 });
    expect(await repo.append(change, "flag-actor")).toBeNull();
    expect(await repo.append({ ...change, expectedRevision: 1 }, "flag-actor")).toBeNull();
    await expect(
      repo.append({ ...change, enabled: false, expectedRevision: 1 }, "missing-actor"),
    ).rejects.toThrow();
    expect(
      await repo.append({ ...change, enabled: false, expectedRevision: 1 }, "flag-actor"),
    ).toEqual({ key: "billing", enabled: false, revision: 2 });
    const history = await binding
      .prepare(
        "SELECT revision, enabled, actor_id, reason FROM feature_flag_changes WHERE key = ? ORDER BY revision",
      )
      .bind("billing")
      .all();
    expect(history.results).toEqual([
      { revision: 1, enabled: 1, actor_id: "flag-actor", reason: "Release review" },
      { revision: 2, enabled: 0, actor_id: "flag-actor", reason: "Release review" },
    ]);
  });

  it("enforces relational integrity and rolls back a failed D1 batch", async () => {
    await expect(
      binding.batch([
        binding
          .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
          .bind("rollback", "Test"),
        binding
          .prepare("INSERT INTO characters (id, campaign_id, owner_id, name) VALUES (?, ?, ?, ?)")
          .bind("orphan", "missing", "rollback", "Test"),
      ]),
    ).rejects.toThrow();
    expect(await createRepositories(createDatabase(binding)).users.findById("rollback")).toBeNull();
    expect((await binding.prepare("PRAGMA foreign_key_check").all()).results).toEqual([]);
  });

  it("reads real Drizzle rows and hides soft-deleted campaigns and characters without destroying inventory", async () => {
    await binding.batch([
      binding
        .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
        .bind("u", "Test player"),
      binding
        .prepare("INSERT INTO users (id, display_name) VALUES (?, ?)")
        .bind("other", "Other player"),
      binding
        .prepare("INSERT INTO campaigns (id, owner_id, name) VALUES (?, ?, ?)")
        .bind("c", "u", "Test campaign"),
      binding
        .prepare("INSERT INTO campaigns (id, owner_id, name) VALUES (?, ?, ?)")
        .bind("other-c", "other", "Other campaign"),
      binding
        .prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES (?, ?)")
        .bind("c", "u"),
      binding
        .prepare("INSERT INTO characters (id, campaign_id, owner_id, name) VALUES (?, ?, ?, ?)")
        .bind("ch", "c", "u", "Test character"),
      binding.prepare("INSERT INTO items (id, name) VALUES (?, ?)").bind("i", "Test item"),
      binding
        .prepare(
          "INSERT INTO character_inventory (id, character_id, item_id, quantity) VALUES (?, ?, ?, ?)",
        )
        .bind("inv", "ch", "i", 2),
    ]);
    const repos = createRepositories(createDatabase(binding));
    expect(await repos.users.findById("u")).toEqual({ id: "u", displayName: "Test player" });
    expect(await repos.users.findById("absent")).toBeNull();
    expect((await repos.campaigns.listActiveForOwner("u")).map((row) => row.id)).toEqual(["c"]);
    expect((await repos.campaigns.findActiveById("c"))?.deletedAt).toBeNull();
    expect((await repos.characters.listActiveForCampaign("c")).map((row) => row.id)).toEqual([
      "ch",
    ]);
    expect((await repos.characters.findActiveById("ch"))?.campaignId).toBe("c");
    expect(await repos.inventory.listForActiveCharacter("ch")).toEqual([
      { id: "inv", characterId: "ch", itemId: "i", quantity: 2 },
    ]);
    await expect(
      binding
        .prepare("INSERT INTO campaign_members (campaign_id, user_id) VALUES ('c', 'u')")
        .run(),
    ).rejects.toThrow();
    await expect(
      binding
        .prepare(
          "INSERT INTO character_inventory (id, character_id, item_id, quantity) VALUES ('bad', 'ch', 'i', 0)",
        )
        .run(),
    ).rejects.toThrow();
    await expect(binding.prepare("DELETE FROM campaigns WHERE id = 'c'").run()).rejects.toThrow();
    const at = new Date("2026-01-01T00:00:00Z");
    expect(await repos.campaigns.softDelete("c", at)).toBe(true);
    expect(await repos.campaigns.softDelete("c", at)).toBe(false);
    expect(await repos.campaigns.findActiveById("c")).toBeNull();
    expect(await repos.characters.findActiveById("ch")).toBeNull();
    expect(await repos.characters.listActiveForCampaign("c")).toEqual([]);
    expect(await repos.inventory.listForActiveCharacter("ch")).toEqual([]);
    expect(
      await binding
        .prepare("SELECT quantity FROM character_inventory WHERE id = 'inv'")
        .first("quantity"),
    ).toBe(2);
    // Local recovery simulation only; no application restore API is authorized.
    await binding.prepare("UPDATE campaigns SET deleted_at = NULL WHERE id = 'c'").run();
    expect((await repos.inventory.listForActiveCharacter("ch")).length).toBe(1);
    expect(await repos.characters.softDelete("ch", at)).toBe(true);
    expect(await repos.characters.softDelete("ch", at)).toBe(false);
    expect(await repos.characters.findActiveById("ch")).toBeNull();
    expect(await repos.inventory.listForActiveCharacter("ch")).toEqual([]);
    expect(
      await binding
        .prepare("SELECT deleted_at FROM characters WHERE id = 'ch'")
        .first("deleted_at"),
    ).toBe(at.getTime());
  });

  it("propagates query failures and isolates databases", async () => {
    const repos = createRepositories(createDatabase(isolated));
    await expect(repos.users.findById("u")).rejects.toThrow();
    await isolated.batch(statements.map((sql) => isolated.prepare(sql)));
    expect(await repos.users.findById("u")).toBeNull();
  });

  it("reports local D1 readiness through the Hono health endpoint", async () => {
    const response = await createApp().request(
      "https://endless-codex.com/api/v1/health/detailed",
      {},
      { APP_ENV: "test", LOG_LEVEL: "error", DB: binding } as never,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = (await response.json()) as { checks: { database: { status: string } } };
    expect(body.checks.database.status).toBe("ok");
  });
});
