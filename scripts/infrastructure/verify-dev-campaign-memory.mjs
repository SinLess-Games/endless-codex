// Development-only, private loopback remote binding test with exact cleanup.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { getPlatformProxy } from "wrangler";
import process from "node:process";
assert.deepEqual(process.argv.slice(2), ["--run-dev"]);
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve("wrangler/package.json"))("esbuild");
const temp = await mkdtemp(join(tmpdir(), "ec-campaign-memory-live-"));
const campaign = "memory-fixture-" + randomUUID(),
  other = "memory-fixture-" + randomUUID();
const user = "memory-fixture-" + randomUUID(),
  visitor = "memory-fixture-" + randomUUID();
const tokens = [randomBytes(32).toString("hex"), randomBytes(32).toString("hex")];
const hash = (t) => createHash("sha256").update(t).digest("hex");
const now = new Date(),
  at = now.getTime();
let proxy;
try {
  const configPath = join(temp, "wrangler.json");
  await writeFile(
    configPath,
    JSON.stringify({
      name: "endless-codex-dev-memory-test",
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
  const file = join(temp, "memory-search.mjs");
  await build({
    stdin: {
      contents:
        'export {createCampaignMemoryStore} from "./src/worker/database/campaign-memory"; export {campaignMemorySearchFromEnv} from "./src/worker/lib/rules/campaign-memory-search";',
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
  const { createCampaignMemoryStore, campaignMemorySearchFromEnv } = await import("file://" + file);
  proxy = await getPlatformProxy({
    configPath,
    envFiles: [],
    persist: false,
    remoteBindings: true,
  });
  const env = proxy.env,
    db = env.DB,
    q = (sql, ...args) => db.prepare(sql).bind(...args);
  assert.equal(
    await q(
      "SELECT enabled FROM feature_flag_changes WHERE key='campaigns' ORDER BY revision DESC LIMIT 1",
    ).first("enabled"),
    1,
  );
  await db.batch([
    ...[user, visitor].flatMap((u, i) => [
      q("INSERT INTO users(id,display_name) VALUES(?,'Synthetic memory fixture')", u),
      q(
        "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?,?,?)",
        u,
        u + "@example.test",
        at - 1000,
      ),
      q(
        "INSERT INTO auth_web_sessions(id,user_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?)",
        randomUUID(),
        u,
        hash(tokens[i]),
        at - 1000,
        at + 600000,
      ),
    ]),
    ...[
      [campaign, user],
      [other, visitor],
    ].flatMap(([c, u]) => [
      q("INSERT INTO campaigns(id,owner_id,name) VALUES(?,?,'Synthetic memory campaign')", c, u),
      q(
        "INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES(?,?,?)",
        c,
        u,
        at - 1000,
      ),
    ]),
  ]);
  const store = createCampaignMemoryStore(db),
    service = campaignMemorySearchFromEnv(env);
  const draft = {
    operationId: randomUUID(),
    expectedBranch: 0,
    key: "orchard",
    kind: "npc",
    audience: "party",
    title: "Silver orchard ferryman",
    summary: "The imaginary ferryman promised to guide travelers across the moonlit river.",
  };
  const memory = await store.append(tokens[0], campaign, draft, now);
  assert.ok(memory);
  assert.equal(await store.append(tokens[1], campaign, draft, now), null);
  assert.equal(await store.authorized(tokens[1], campaign, now), null);
  // Claim exactly the fixture then exercise the actual service using its bound index.
  // There are no other memories on development during initial verification.
  assert.equal(
    await q("SELECT count(*) AS n FROM campaign_memories WHERE campaign_id<>?", campaign).first(
      "n",
    ),
    0,
  );
  assert.equal(await service.indexNext(now), true);
  console.log("Development fictional memory recorded and vector upsert accepted");
  for (let i = 0; i < 36; i++) {
    const recalled = await service.recall(
      tokens[0],
      campaign,
      "moonlit river ferryman promise",
      new Date(),
    );
    if (recalled?.some((r) => r.memory.fingerprint === memory.fingerprint)) {
      assert.deepEqual(
        recalled.find((r) => r.memory.fingerprint === memory.fingerprint).memory,
        memory,
      );
      assert.equal(await service.recall(tokens[1], campaign, "ferryman", new Date()), null);
      assert.deepEqual(await service.recall(tokens[1], other, "ferryman", new Date()), []);
      console.log("Live semantic recall and cross-campaign refusal verified");
      break;
    }
    if (i === 35) throw new Error("Memory index not visible");
    await new Promise((r) => setTimeout(r, 5000));
  }
} finally {
  try {
    if (proxy) {
      const db = proxy.env.DB;
      const rows = await db
        .prepare("SELECT fingerprint FROM campaign_memories WHERE campaign_id IN (?,?)")
        .bind(campaign, other)
        .all();
      if (rows.results.length)
        await proxy.env.RULESET_PLUGIN_INDEX.deleteByIds(rows.results.map((r) => r.fingerprint));
      await db.batch([
        db
          .prepare("DELETE FROM campaign_memories WHERE campaign_id IN (?,?)")
          .bind(campaign, other),
        db.prepare("DELETE FROM campaign_members WHERE campaign_id IN (?,?)").bind(campaign, other),
        db.prepare("DELETE FROM campaigns WHERE id IN (?,?)").bind(campaign, other),
        db.prepare("DELETE FROM auth_web_sessions WHERE user_id IN (?,?)").bind(user, visitor),
        db.prepare("DELETE FROM auth_identities WHERE user_id IN (?,?)").bind(user, visitor),
        db.prepare("DELETE FROM users WHERE id IN (?,?)").bind(user, visitor),
      ]);
      const count = await db
        .prepare("SELECT count(*) n FROM campaigns WHERE id IN (?,?)")
        .bind(campaign, other)
        .first("n");
      assert.equal(count, 0);
      console.log("Exact test campaigns, users and memories removed; vector deletion accepted.");
    }
  } finally {
    await proxy?.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}
