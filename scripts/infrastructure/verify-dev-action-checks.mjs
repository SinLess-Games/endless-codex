// Real development D1, original synthetic records only. Exact fixture cleanup.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { getPlatformProxy } from "wrangler";
import process from "node:process";
assert.deepEqual(process.argv.slice(2), ["--run-dev"]);
const require = createRequire(import.meta.url),
  { build } = createRequire(require.resolve("wrangler/package.json"))("esbuild");
const temp = await mkdtemp(join(tmpdir(), "ec-action-checks-"));
const campaign = "action-fixture-" + randomUUID(),
  hero = "action-fixture-" + randomUUID(),
  users = ["owner", "player", "visitor"].map((x) => "action-fixture-" + x + "-" + randomUUID()),
  tokens = users.map(() => randomBytes(32).toString("hex")),
  now = new Date(),
  at = now.getTime();
let proxy;
try {
  const configPath = join(temp, "wrangler.json");
  await writeFile(
    configPath,
    JSON.stringify({
      name: "endless-codex-dev-action-test",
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
    }),
    { mode: 0o600 },
  );
  const file = join(temp, "checks.mjs");
  await build({
    stdin: {
      contents:
        'export {createCampaignActionChecks} from "./src/worker/database/campaign-action-checks";export {createCampaignMemoryStore} from "./src/worker/database/campaign-memory";export {newBuiltInSheet,CampaignSystem} from "./src/shared/schemas/campaign-persistence";',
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
  const { createCampaignActionChecks, createCampaignMemoryStore, newBuiltInSheet, CampaignSystem } =
    await import("file://" + file);
  proxy = await getPlatformProxy({
    configPath,
    envFiles: [],
    persist: false,
    remoteBindings: true,
  });
  const db = proxy.env.DB,
    q = (sql, ...args) => db.prepare(sql).bind(...args);
  const checks = createCampaignActionChecks(db),
    memories = createCampaignMemoryStore(db);
  await db.batch([
    ...users.flatMap((u, i) => [
      q("INSERT INTO users(id,display_name) VALUES(?,'Synthetic action fixture')", u),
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
        createHash("sha256").update(tokens[i]).digest("hex"),
        at - 1000,
        at + 600000,
      ),
    ]),
    q(
      "INSERT INTO campaigns(id,owner_id,name) VALUES(?,?,'Synthetic check campaign')",
      campaign,
      users[0],
    ),
    ...users
      .slice(0, 2)
      .map((u) =>
        q(
          "INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES(?,?,?)",
          campaign,
          u,
          at - 1000,
        ),
      ),
    q(
      "INSERT INTO campaign_rulesets(campaign_id,system,ruleset_version,sheet_version) VALUES(?,'dnd-3.5',1,1)",
      campaign,
    ),
    q(
      "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES(?,?,?,'Synthetic hero')",
      hero,
      campaign,
      users[1],
    ),
    q(
      "INSERT INTO character_sheets(character_id,sheet,revision,saved_at) VALUES(?,?,1,?)",
      hero,
      JSON.stringify(newBuiltInSheet(CampaignSystem.Dnd35)),
      at,
    ),
  ]);
  const draft = {
      operationId: randomUUID(),
      characterId: hero,
      expectedBranch: 0,
      expectedRevision: 1,
      statistic: "ability.str.modifier",
      action: "Lift an imaginary rock",
    },
    approval = { operationId: draft.operationId, difficulty: 10 },
    receipt = { operationId: draft.operationId };
  assert.equal(await checks.submit(tokens[2], campaign, draft, now), null);
  assert.ok(await checks.submit(tokens[1], campaign, draft, now));
  assert.equal(await checks.resolve(tokens[1], campaign, receipt, now), null);
  assert.equal(await checks.approve(tokens[1], campaign, approval, now), null);
  assert.ok(await checks.approve(tokens[0], campaign, approval, now));
  const [a, b] = await Promise.all([
    checks.resolve(tokens[1], campaign, receipt, now),
    checks.resolve(tokens[1], campaign, receipt, now),
  ]);
  assert.ok(a);
  assert.deepEqual(a, b);
  assert.ok(a.roll >= 1 && a.roll <= 20);
  assert.equal(
    (await memories.list(tokens[1], campaign, now)).filter(
      (m) => m.operationId === draft.operationId,
    ).length,
    1,
  );
  assert.equal(
    await q("SELECT revision FROM character_sheets WHERE character_id=?", hero).first("revision"),
    1,
  );
  assert.equal(await checks.resolve(tokens[2], campaign, receipt, now), null);
  console.log(
    "Verified live development: authenticated player action, DM approval, concurrent roll receipt, exactly one memory, unchanged sheet.",
  );
} finally {
  try {
    if (proxy) {
      const db = proxy.env.DB;
      await db.batch([
        db.prepare("DELETE FROM campaign_action_checks WHERE campaign_id=?").bind(campaign),
        db.prepare("DELETE FROM campaign_memories WHERE campaign_id=?").bind(campaign),
        db.prepare("DELETE FROM characters WHERE id=? AND campaign_id=?").bind(hero, campaign),
        db.prepare("DELETE FROM campaign_members WHERE campaign_id=?").bind(campaign),
        db.prepare("DELETE FROM campaigns WHERE id=?").bind(campaign),
        ...users.flatMap((u) => [
          db.prepare("DELETE FROM auth_web_sessions WHERE user_id=?").bind(u),
          db.prepare("DELETE FROM auth_identities WHERE user_id=?").bind(u),
          db.prepare("DELETE FROM users WHERE id=?").bind(u),
        ]),
      ]);
      assert.equal(
        await db.prepare("SELECT count(*) n FROM campaigns WHERE id=?").bind(campaign).first("n"),
        0,
      );
      console.log("Exact synthetic development fixtures removed.");
    }
  } finally {
    await proxy?.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}
