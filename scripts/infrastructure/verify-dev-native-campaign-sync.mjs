import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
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
assert.equal(built.vars.AUTH_NATIVE_HOSTED_CAMPAIGN_SYNC_ENABLED, "true");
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
const temp = await mkdtemp(join(tmpdir(), "ec-hosted-sync-check-"));
const settingsPath = join(temp, "wrangler.json");
let proxy;
let mf;
let db;
let clean;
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

  const now = Date.now();
  const android = "endless-codex-android",
    desktop = "endless-codex-desktop";
  const first = { id: "android-dev-" + randomBytes(32).toString("hex"), app: android };
  const second = { id: "android-dev-" + randomBytes(32).toString("hex"), app: android };
  const ordinary = { id: "synthetic-normal-" + stamp, app: android };
  const enrolled = [first, second, ordinary];
  const devices = enrolled.map((person) => ({
    clientId: person.app,
    person,
    family: randomUUID(),
    bearer: randomBytes(32).toString("hex"),
  }));
  devices.push({
    clientId: desktop,
    person: first,
    family: randomUUID(),
    bearer: randomBytes(32).toString("hex"),
  });
  const [phone, other, regular, computer] = devices;
  const pilot = "dev-sync-pilot-" + stamp;
  const notPilot = "regular-dev-campaign-" + stamp;
  const privateOther = "dev-sync-other-" + stamp;
  const hero = "dev-sync-hero-" + stamp;
  const stmt = (sql, ...args) => db.prepare(sql).bind(...args);
  const entry = {
    system: "dnd-3.5",
    sheetVersion: 1,
    abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    experience: 0,
    skillRankHalves: [],
  };
  await db.batch([
    ...enrolled.flatMap(({ id }) => [
      stmt("INSERT INTO users(id,display_name) VALUES(?,'Synthetic hosted sync test')", id),
      stmt(
        "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?,?,?)",
        id,
        id + "@example.test",
        now,
      ),
    ]),
    ...devices.flatMap(({ clientId, person, family, bearer }) => [
      stmt(
        "INSERT INTO auth_native_session_families(id,user_id,client_id,created_at,expires_at) VALUES(?,?,?,?,?)",
        family,
        person.id,
        clientId,
        now,
        now + 180_000,
      ),
      stmt(
        "INSERT INTO auth_native_session_tokens(id,family_id,access_hash,refresh_hash,created_at,access_expires_at) VALUES(?,?,?,?,?,?)",
        randomUUID(),
        family,
        createHash("sha256").update(bearer).digest("hex"),
        randomBytes(32).toString("hex"),
        now,
        now + 180_000,
      ),
    ]),
    ...[
      [pilot, first.id],
      [notPilot, first.id],
      [privateOther, second.id],
    ].flatMap(([id, owner]) => [
      stmt(
        "INSERT INTO campaigns(id,owner_id,name) VALUES(?,?,'Synthetic hosted sync campaign')",
        id,
        owner,
      ),
      stmt(
        "INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES(?,?,?)",
        id,
        owner,
        now,
      ),
      stmt(
        "INSERT INTO campaign_rulesets(campaign_id,system,ruleset_version,sheet_version) VALUES(?,'dnd-3.5',1,1)",
        id,
      ),
    ]),
    stmt(
      "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES(?,?,?,'Synthetic hosted sync hero')",
      hero,
      pilot,
      first.id,
    ),
    stmt(
      "INSERT INTO character_sheets(character_id,sheet,revision,saved_at) VALUES(?,?,1,?)",
      hero,
      JSON.stringify(entry),
      now,
    ),
  ]);
  clean = async () => {
    await db.batch([
      stmt(
        "DELETE FROM auth_native_session_families WHERE id IN (?,?,?,?)",
        ...devices.map((item) => item.family),
      ),
      stmt("DELETE FROM characters WHERE id=?", hero),
      stmt(
        "DELETE FROM campaign_members WHERE campaign_id IN (?,?,?)",
        pilot,
        notPilot,
        privateOther,
      ),
      stmt("DELETE FROM campaigns WHERE id IN (?,?,?)", pilot, notPilot, privateOther),
      stmt(
        "DELETE FROM auth_identities WHERE user_id IN (?,?,?)",
        ...enrolled.map((item) => item.id),
      ),
      stmt("DELETE FROM users WHERE id IN (?,?,?)", ...enrolled.map((item) => item.id)),
    ]);
    assert.equal(
      await stmt(
        "SELECT count(*) AS n FROM users WHERE id IN (?,?,?)",
        ...enrolled.map((item) => item.id),
      ).first("n"),
      0,
    );
    console.log("Removed synthetic campaigns, characters, accounts and native sessions.");
  };
  const url = "https://dev.endless-codex.com/api/v1/auth/native/preferences";
  async function call(device, body, status = 200, origin = "http://tauri.localhost") {
    const response = await fetch(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: {
        Origin: origin,
        "Content-Type": "application/json",
        ...(device ? { Authorization: "Bearer " + device.bearer } : {}),
      },
      body: JSON.stringify({ clientId: device?.clientId ?? android, ...body }),
    });
    assert.equal(response.status, status);
    if (status === 200) {
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.equal(response.headers.get("access-control-allow-origin"), origin);
      return response.json();
    }
  }
  const list = { campaignSync: { kind: "list-campaigns" } };
  const scope = { campaignSync: { kind: "character", campaignId: pilot, characterId: hero } };
  const cors = await fetch(url, {
    method: "OPTIONS",
    redirect: "manual",
    headers: {
      Origin: "http://tauri.localhost",
      "Access-Control-Request-Method": "POST",
      "Access-Control-Request-Headers": "authorization,content-type",
    },
  });
  assert.equal(cors.status, 204);
  await call(undefined, list, 401);
  await call(regular, list, 404);
  await call(phone, scope, 403, "https://untrusted.example");
  await call({ ...phone, clientId: desktop }, scope, 404);
  await call(other, scope, 404);
  const mine = await call(phone, list);
  assert.deepEqual(
    mine.items.map((row) => row.id),
    [pilot],
  );
  assert.deepEqual(
    (await call(other, list)).items.map((row) => row.id),
    [privateOther],
  );
  assert.deepEqual(
    (
      await call(computer, { campaignSync: { kind: "list-characters", campaignId: pilot } })
    ).items.map((row) => row.id),
    [hero],
  );
  const before = await call(phone, scope);
  assert.match(before.marker, /^[0-9a-f]{64}$/);
  assert.deepEqual(await call(computer, scope), before);
  await stmt(
    "UPDATE character_sheets SET revision=2,sheet=?,saved_at=? WHERE character_id=?",
    JSON.stringify({ ...entry, experience: 5 }),
    Date.now(),
    hero,
  ).run();
  const after = await call(computer, scope);
  assert.notEqual(after.marker, before.marker);
  assert.deepEqual(await call(phone, scope), after);
  await stmt(
    "UPDATE auth_native_session_families SET revoked_at=? WHERE id=?",
    Date.now(),
    phone.family,
  ).run();
  await call(phone, scope, 404);
  assert.ok(Object.hasOwn(await call(computer, {}), "highContrast"));
  console.log(
    "PASS: hosted Android and desktop agree on synthetic campaign changes; cross-account, wrong-app, revoked and missing sessions are denied; preferences still work.",
  );
} finally {
  try {
    await clean?.();
  } finally {
    await mf?.dispose();
    await proxy?.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}
