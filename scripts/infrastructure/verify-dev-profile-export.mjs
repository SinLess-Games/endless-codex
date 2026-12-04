import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { deflateSync } from "node:zlib";
import {
  startRemoteProxySession,
  unstable_convertConfigBindingsToStartWorkerBindings,
  unstable_getMiniflareWorkerOptions,
  unstable_readConfig,
} from "wrangler";

assert.deepEqual(process.argv.slice(2), ["--run"], "Use --run to exercise dev D1 and R2.");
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
const sha = (value) => createHash("sha256").update(value).digest("hex");
const campaign = "ec-hosted-smoke-campaign-" + stamp;
const temp = await mkdtemp(join(tmpdir(), "ec-profile-dev-check-"));
const settingsPath = join(temp, "wrangler.json");
let proxy;
let mf;
let db;
let media;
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
      r2_buckets: [{ ...built.r2_buckets[0], remote: true }],
      vars: {
        APP_ENV: "test",
        LOG_LEVEL: "error",
        AUTH_OAUTH_PREVIEW_ORIGIN: origin,
        AUTH_ADMISSION_KEY: randomBytes(32).toString("base64url"),
        AUTH_ACCOUNT_PROFILE_PREVIEW_ENABLED: "true",
        AUTH_PROFILE_COSMETIC_PREVIEW_ENABLED: "true",
        AUTH_PROFILE_COSMETIC_TEST_PURCHASES_ENABLED: "true",
        AUTH_PUBLIC_PROFILE_PREVIEW_ENABLED: "true",
        AUTH_ACCOUNT_EXPORT_PREVIEW_ENABLED: "true",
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
  media = await mf.getR2Bucket("PROFILE_MEDIA");
  assert.equal(
    await db
      .prepare("SELECT COUNT(*) AS n FROM d1_migrations WHERE name='0026_account_export_jobs.sql'")
      .first("n"),
    1,
  );
  console.log("Dev D1 and R2 bound over Cloudflare’s private remote connection.");
  const seeds = {
    pictures: ["codex-mark", "violet-orb"],
    frames: ["silver-border", "gilded-veil"],
    banners: ["nightfall", "astral-road"],
  };
  for (const [folder, ids] of Object.entries(seeds)) {
    for (const id of ids) {
      const key = "profiles/catalog/v1/" + folder + "/" + id + ".png";
      const file = await readFile("assets/profile-cosmetics/" + folder + "/" + id + ".png");
      const saved = await media.get(key);
      if (saved) {
        assert.equal(
          sha(Buffer.from(await saved.arrayBuffer())),
          sha(file),
          "Existing catalog bytes differ: " + id,
        );
        assert.equal(saved.httpMetadata?.contentType, "image/png");
      } else {
        await media.put(key, file, { httpMetadata: { contentType: "image/png" } });
      }
    }
  }
  console.log("Six catalog assets verified in dev R2.");
  const at = Date.now();
  const statement = (sql, ...args) => db.prepare(sql).bind(...args);
  await db.batch([
    ...fixtures.flatMap((f) => [
      statement(
        "INSERT INTO users(id,display_name) VALUES(?,'Synthetic Phase 4.5 smoke fixture')",
        f.id,
      ),
      statement(
        "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?,?,?)",
        f.id,
        f.id + "@example.test",
        at,
      ),
      statement(
        "INSERT INTO auth_web_sessions(id,user_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?)",
        randomUUID(),
        f.id,
        sha(f.token),
        at,
        at + 900_000,
      ),
    ]),
    ...["authEmailPassword", "publicProfiles"].map((flag) =>
      statement(
        `INSERT INTO feature_flag_changes(key,revision,enabled,actor_id,reason)
       SELECT ?1,(SELECT coalesce(max(revision),0)+1 FROM feature_flag_changes WHERE key=?1),1,?2,'Temporary private hosted binding smoke test'
       WHERE coalesce((SELECT enabled FROM feature_flag_changes WHERE key=?1 ORDER BY revision DESC LIMIT 1),0)<>1`,
        flag,
        a.id,
      ),
    ),
    statement(
      "INSERT INTO campaigns(id,owner_id,name) VALUES(?,?,'Synthetic export campaign')",
      campaign,
      a.id,
    ),
    statement(
      `WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<1200)
      INSERT INTO campaign_membership_events(id,campaign_id,actor_id,subject_id,kind)
      SELECT ?1||'-'||x,?1,?2,?2,'accept-invite' FROM n`,
      campaign,
      a.id,
    ),
  ]);
  seeded = true;

  async function request(f, route, opts = {}) {
    const root = "/api/v1/";
    const method = opts.method ?? "POST";
    const response = await fetch(origin + root + route, {
      method,
      redirect: "manual",
      headers: {
        ...(f ? { Cookie: "authjs.session-token=" + f.token } : {}),
        ...(method === "POST"
          ? { Origin: origin, "Content-Type": opts.mime ?? "application/json" }
          : {}),
        ...(opts.proof ? { "X-CSRF-Token": opts.proof } : {}),
      },
      ...(method === "POST" ? { body: opts.bytes ?? JSON.stringify(opts.body ?? {}) } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    assert.equal(response.status, opts.status ?? 200, route);
    return response;
  }
  const current = (f, route, opts) => request(f, route, opts).then((response) => response.json());
  const profile = "account/profile-preview/";
  const cosmetics = "account/cosmetics-preview/";
  const block = "account/profile-blocking/";
  const archive = "account/data-export/";
  const profileLink = (f, asset) =>
    "profiles-preview/" + f.handle + (asset ? "/media/" + asset : "");
  for (const f of fixtures) {
    const before = await current(f, profile + "read");
    await current(f, profile + "update", {
      proof: before.csrfToken,
      body: {
        username: f.handle,
        profile: { displayName: "Synthetic public name", biography: "private fixture biography" },
        publicProfile: true,
        visibility: {
          displayName: "public",
          picture: "public",
          frame: "public",
          banner: "public",
          biography: "private",
        },
      },
    });
  }
  const wallet = await current(a, cosmetics + "read");
  assert.equal(wallet.testBalance, 50);
  const purchase = { proof: wallet.csrfToken, body: { id: "gilded-veil" } };
  assert.equal((await current(a, cosmetics + "purchase", purchase)).testBalance, 35);
  assert.equal((await current(a, cosmetics + "purchase", purchase)).testBalance, 35);
  for (const [slot, id] of [
    ["picture", "codex-mark"],
    ["frame", "gilded-veil"],
    ["banner", "nightfall"],
  ]) {
    await current(a, cosmetics + "equip", { proof: wallet.csrfToken, body: { slot, id } });
    const live = await request(b, profileLink(a, slot), { method: "GET" });
    assert.equal(live.headers.get("content-type"), "image/png");
    assert.ok((await live.arrayBuffer()).byteLength > 32);
  }
  const view = await current(b, profileLink(a), { method: "GET" });
  assert.deepEqual(view.fields, { displayName: "Synthetic public name" });
  assert.equal(view.media.length, 3);
  await request(null, profileLink(a), { method: "GET", status: 404 });

  function png(channels) {
    const chunk = (kind, data) => {
      const payload = Buffer.concat([Buffer.from(kind), data]);
      let crc = 0xffffffff;
      for (const byte of payload) {
        crc ^= byte;
        for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
      const size = Buffer.alloc(4);
      size.writeUInt32BE(data.length);
      const sum = Buffer.alloc(4);
      sum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
      return Buffer.concat([size, payload, sum]);
    };
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0])),
      chunk("IDAT", deflateSync(Buffer.from([0, ...channels, 255]))),
      chunk("IEND", Buffer.alloc(0)),
    ]);
  }
  const firstImage = png([5, 20, 60]);
  const nextImage = png([90, 20, 2]);
  for (const bytes of [firstImage, nextImage]) {
    await current(a, cosmetics + "upload", { proof: wallet.csrfToken, mime: "image/png", bytes });
  }
  const picturePrefix = "profiles/uploads/v1/pictures/" + sha("profile-cosmetics:" + a.id) + "/";
  assert.equal((await media.list({ prefix: picturePrefix })).objects.length, 1);
  const beforeInvalid = await media.head(picturePrefix + "picture.png");
  await request(a, cosmetics + "upload", {
    proof: wallet.csrfToken,
    mime: "image/png",
    bytes: Buffer.from("invalid"),
    status: 415,
  });
  assert.equal((await media.head(picturePrefix + "picture.png")).etag, beforeInvalid.etag);
  await current(a, cosmetics + "equip", {
    proof: wallet.csrfToken,
    body: { slot: "picture", id: "uploaded-picture" },
  });
  await request(b, profileLink(a, "picture"), { method: "GET", status: 404 });
  await request(b, cosmetics + "assets/uploaded-picture", { method: "GET", status: 404 });
  await request(a, cosmetics + "assets/uploaded-picture", { method: "GET" });
  console.log(
    "PASS: profile picture, frame, banner, sandbox purchase, private upload and replacement.",
  );

  const beforeBlock = await current(b, block + "read");
  const blocked = await current(b, block + "block", {
    proof: beforeBlock.csrfToken,
    body: { username: a.handle },
  });
  assert.equal(blocked.blocked.length, 1);
  for (const [who, target] of [
    [a, b],
    [b, a],
  ]) {
    await request(who, profileLink(target), { method: "GET", status: 404 });
  }
  await request(b, profileLink(a, "frame"), { method: "GET", status: 404 });
  await current(b, block + "unblock", {
    proof: blocked.csrfToken,
    body: { blockId: blocked.blocked[0].id },
  });
  await request(b, profileLink(a, "frame"), { method: "GET" });
  console.log("PASS: private fields, two-way blocking, direct media denial, and unblock.");

  const checks = await Promise.all(fixtures.map((f) => current(f, archive + "csrf")));
  const proof = checks[0].csrfToken;
  await request(a, archive + "request", { status: 202, proof });
  let ready;
  for (let i = 0; i < 30; i++) {
    ready = await current(a, archive + "status", { proof });
    if (ready.state === "ready" || ready.state === "failed") break;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  assert.equal(ready?.state, "ready");
  assert.ok(Math.abs(Date.parse(ready.expiresAt) - Date.now() - 86_400_000) < 60_000);
  await request(b, archive + "download", { proof: checks[1].csrfToken, status: 404 });
  const payload = await current(a, archive + "download", { proof });
  assert.equal(payload.membershipHistory.length, 1200);
  assert.equal(payload.account.email, a.id + "@example.test");
  assert.ok(!JSON.stringify(payload).includes(b.id));
  await statement(
    "UPDATE account_export_jobs SET expires_at=? WHERE user_id=?",
    Date.now() - 10,
    a.id,
  ).run();
  await request(a, archive + "download", { proof, status: 404 });
  console.log("PASS: 1,200-row background export, account isolation, and expired download denial.");
} finally {
  try {
    if (seeded) {
      await db.batch([
        db.prepare("DELETE FROM campaign_membership_events WHERE campaign_id=?").bind(campaign),
        db.prepare("DELETE FROM campaigns WHERE id=?").bind(campaign),
        db.prepare("DELETE FROM feature_flag_changes WHERE actor_id=?").bind(a.id),
        db.prepare("DELETE FROM auth_web_sessions WHERE user_id IN (?,?)").bind(a.id, b.id),
        db.prepare("DELETE FROM auth_identities WHERE user_id IN (?,?)").bind(a.id, b.id),
        db.prepare("DELETE FROM users WHERE id IN (?,?)").bind(a.id, b.id),
      ]);
      for (const f of fixtures) {
        const profileDigest = sha("profile-cosmetics:" + f.id);
        const exportDigest = sha("private-export:" + f.id);
        const visible = await media.list({ prefix: "profiles/exports/v1/" + exportDigest + "/" });
        await media.delete([
          "profiles/private/v1/" + profileDigest + ".json",
          "profiles/uploads/v1/pictures/" + profileDigest + "/picture.png",
          ...visible.objects.map((item) => item.key),
        ]);
      }
      console.log("Removed the synthetic test accounts and their private R2 files.");
    }
  } finally {
    await mf?.dispose();
    await proxy?.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}
