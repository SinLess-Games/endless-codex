import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import {
  startRemoteProxySession,
  unstable_convertConfigBindingsToStartWorkerBindings,
  unstable_getMiniflareWorkerOptions,
  unstable_readConfig,
} from "wrangler";

assert.deepEqual(process.argv.slice(2), ["--run"], "Use --run to exercise dev D1.");
const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(
  require.resolve("wrangler/package.json"),
)("miniflare");
const content = await readFile("dist/endless_codex/wrangler.json");
const built = JSON.parse(content);
assert.equal(built.name, "endless-codex-dev");
assert.equal(built.vars.APP_ENV, "development");
assert.deepEqual(built.routes, [{ pattern: "dev.endless-codex.com", custom_domain: true }]);
assert.equal(built.d1_databases.length, 1);
assert.equal(built.d1_databases[0].database_name, "endless-codex-dev");
assert.equal(built.d1_databases[0].database_id, "6e61d5e3-a4b6-44da-8db0-e3bc963ee595");
assert.deepEqual(built.r2_buckets, [
  { binding: "PROFILE_MEDIA", bucket_name: "endless-codex-assets-dev" },
]);
const token = parseEnv(await readFile("infrastructure/.env", "utf8")).DEV_CLOUDFLARE_API_TOKEN;
if (!/^[A-Za-z0-9_-]{20,250}$/.test(token ?? "")) throw new Error("Invalid development token.");
process.env.CLOUDFLARE_API_TOKEN = token;
const port = await new Promise((resolve, reject) => {
  const server = createServer();
  server.once("error", reject).listen(0, "127.0.0.1", () => {
    const value = server.address().port;
    server.close((error) => (error ? reject(error) : resolve(value)));
  });
});
const origin = "http://127.0.0.1:" + port;
const stamp = randomBytes(6).toString("hex");
const fixtures = ["a", "b"].map((suffix) => ({
  id: "ec-hosted-smoke-" + stamp + "-" + suffix,
  handle: "smoke_" + stamp + "_" + suffix,
  token: randomBytes(32).toString("hex"),
}));
const [a, b] = fixtures;
const campaign = "ec-hosted-smoke-campaign-" + stamp;
const temp = await mkdtemp(join(tmpdir(), "ec-campaign-dev-check-"));
const settingsPath = join(temp, "wrangler.json");
let proxy;
let mf;
let db;
let seeded = false;
try {
  await writeFile(
    settingsPath,
    JSON.stringify({
      name: "endless-codex-dev-binding-test",
      compatibility_date: built.compatibility_date,
      compatibility_flags: built.compatibility_flags,
      workers_dev: false,
      preview_urls: false,
      d1_databases: [{ ...built.d1_databases[0], remote: true, migrations_dir: undefined }],
      vars: {
        APP_ENV: "test",
        LOG_LEVEL: "error",
        AUTH_OAUTH_PREVIEW_ORIGIN: origin,
        AUTH_ADMISSION_KEY: randomBytes(32).toString("base64url"),
      },
    }),
    { mode: 0o600 },
  );
  const config = unstable_readConfig({ config: settingsPath });
  proxy = await startRemoteProxySession(
    unstable_convertConfigBindingsToStartWorkerBindings(config),
  );
  await proxy.ready;
  const { workerOptions, externalWorkers } = unstable_getMiniflareWorkerOptions(config, undefined, {
    remoteProxyConnectionString: proxy.remoteProxyConnectionString,
  });
  // The deployed artifact is a single bundle, so no local module rules are needed.
  delete workerOptions.modulesRules;
  mf = new Miniflare(
    convertV4MiniflareOptions({
      host: "127.0.0.1",
      port,
      cf: false,
      workers: [
        {
          ...workerOptions,
          name: config.name,
          modules: true,
          script: await readFile("dist/endless_codex/index.js", "utf8"),
        },
        ...externalWorkers,
      ],
    }),
  );
  db = await mf.getD1Database("DB");

  assert.equal(
    await db
      .prepare("SELECT count(*) AS n FROM d1_migrations WHERE name='0038_campaign_progress.sql'")
      .first("n"),
    1,
  );
  const now = Date.now();
  const owner = a.id;
  const dm = b.id;
  const cp = randomUUID();
  const safety = randomUUID();
  const request = randomUUID();
  const appointment = randomUUID();
  const ps = randomUUID();
  const quest = randomUUID();
  const encounter = randomUUID();
  const early = {
    quests: [{ id: quest, title: "Find the ford", status: "open" }],
    encounters: [{ id: encounter, title: "The ford", status: "active", round: 1 }],
  };
  const late = {
    quests: [{ ...early.quests[0], status: "completed" }],
    encounters: [{ ...early.encounters[0], round: 4 }],
  };
  const snapshot = (revision, document) =>
    JSON.stringify({
      formatVersion: 1,
      system: "pathfinder-2e-remaster",
      rulesetVersion: 1,
      sheetVersion: 1,
      lifecycleRevision: 0,
      restoreSequence: 0,
      journalSequence: 0,
      characters: [],
      progress: { revision, document },
    });
  const stmt = (sql, ...args) => db.prepare(sql).bind(...args);
  await db.batch([
    stmt(
      "INSERT INTO users(id,display_name) VALUES (?,'Phase 4.6 synthetic owner'),(?,'Phase 4.6 synthetic DM')",
      owner,
      dm,
    ),
    stmt(
      "INSERT INTO campaigns(id,owner_id,name) VALUES(?,?,'Phase 4.6 synthetic campaign')",
      campaign,
      owner,
    ),
    stmt(
      "INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES(?,?,?),(?,?,?)",
      campaign,
      owner,
      now,
      campaign,
      dm,
      now,
    ),
    stmt(
      "INSERT INTO campaign_rulesets(campaign_id,system,ruleset_version,sheet_version) VALUES(?,'pathfinder-2e-remaster',1,1)",
      campaign,
    ),
    stmt(
      "INSERT INTO campaign_progress(campaign_id,revision,document) VALUES(?,2,?)",
      campaign,
      JSON.stringify(late),
    ),
    stmt(
      "INSERT INTO campaign_play_sessions(id,campaign_id,started_at) VALUES(?,?,?)",
      ps,
      campaign,
      now - 1000,
    ),
    stmt(
      "INSERT INTO campaign_checkpoints(id,campaign_id,name,kind,pinned,snapshot,event_sequence,created_at) VALUES(?,?,'End of play session','automatic',0,?,0,?)",
      cp,
      campaign,
      snapshot(1, early),
      now,
    ),
    stmt(
      "UPDATE campaign_play_sessions SET ended_at=?,checkpoint_id=? WHERE campaign_id=? AND id=?",
      now,
      cp,
      campaign,
      ps,
    ),
    stmt(
      "INSERT INTO campaign_restore_delegates(campaign_id,user_id,appointment_id) VALUES(?,?,?)",
      campaign,
      dm,
      appointment,
    ),
  ]);
  seeded = true;
  const run = (id, tid, save, sequence, parent, current) =>
    stmt(
      "INSERT INTO campaign_restore_runs(request_id,campaign_id,sequence,checkpoint_id,safety_id,parent_sequence,target_event_sequence,previous_event_sequence,restored_at,before_snapshot) VALUES(?,?,?,?,?,?,0,0,?,?)",
      id,
      campaign,
      sequence,
      tid,
      save,
      parent,
      now,
      current,
    );
  await assert.rejects(
    () => run(randomUUID(), cp, safety, 1, 0, snapshot(2, late)).run(),
    /approval/,
  );
  const approve = (id, target) =>
    stmt(
      "INSERT INTO campaign_restore_requests(id,campaign_id,checkpoint_id,appointment_id,requested_by,requested_at,approved_by,approved_at,fingerprint) VALUES(?,?,?,?,?,?,?,?,?)",
      id,
      campaign,
      target,
      appointment,
      dm,
      now,
      owner,
      now,
      "f".repeat(64),
    );
  await db.batch([approve(request, cp), run(request, cp, safety, 1, 0, snapshot(2, late))]);
  const read = async () =>
    JSON.parse(
      await stmt("SELECT document FROM campaign_progress WHERE campaign_id=?", campaign).first(
        "document",
      ),
    );
  assert.deepEqual(await read(), early);
  assert.equal(
    await stmt(
      "SELECT checkpoint_id FROM campaign_play_sessions WHERE campaign_id=? AND id=?",
      campaign,
      ps,
    ).first("checkpoint_id"),
    cp,
  );
  const undo = randomUUID();
  await db.batch([
    approve(undo, safety),
    run(undo, safety, randomUUID(), 2, 0, snapshot(3, early)),
  ]);
  assert.deepEqual(await read(), late);
  console.log(
    "PASS: hosted dev D1 rejected an unapproved restore, rewound quest and encounter progress, and undid the rewind using the safety checkpoint.",
  );
} finally {
  try {
    if (seeded) {
      const stmt = (sql, ...args) => db.prepare(sql).bind(...args);
      await db.batch([
        stmt("DELETE FROM campaign_members WHERE campaign_id=?", campaign),
        stmt("DELETE FROM campaigns WHERE id=?", campaign),
        stmt("DELETE FROM users WHERE id IN (?,?)", a.id, b.id),
      ]);
      assert.equal(
        await stmt("SELECT count(*) AS n FROM users WHERE id IN (?,?)", a.id, b.id).first("n"),
        0,
      );
      console.log("Removed the synthetic campaign and accounts; no feature flags were changed.");
    }
  } finally {
    await mf?.dispose();
    await proxy?.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}
