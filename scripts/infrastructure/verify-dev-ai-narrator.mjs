// Only fictional development input. No production or real player charges.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { getPlatformProxy } from "wrangler";
import process from "node:process";
assert.deepEqual(process.argv.slice(2), ["--run-dev"]);
const require = createRequire(import.meta.url),
  { build } = createRequire(require.resolve("wrangler/package.json"))("esbuild");
const temp = await mkdtemp(join(tmpdir(), "ec-ai-narrator-"));
const campaign = "narrator-fixture-" + randomUUID(),
  user = "narrator-fixture-" + randomUUID(),
  token = randomBytes(32).toString("hex"),
  now = new Date(),
  at = now.getTime();
const operationId = randomUUID();
let proxy;
try {
  const configPath = join(temp, "wrangler.json");
  await writeFile(
    configPath,
    JSON.stringify({
      name: "endless-codex-dev-narrator-test",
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
  const file = join(temp, "narrator.mjs");
  await build({
    stdin: {
      contents:
        'export {executeDevelopmentTurn} from "./src/worker/lib/rules/ai-narrator"; export {createDeadline} from "./src/worker/lib/request/deadline"; export {createCampaignMemoryStore} from "./src/worker/database/campaign-memory";',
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
  const { executeDevelopmentTurn, createDeadline, createCampaignMemoryStore } = await import(
    "file://" + file
  );
  proxy = await getPlatformProxy({
    configPath,
    envFiles: [],
    persist: false,
    remoteBindings: true,
  });
  const env = proxy.env,
    db = env.DB,
    q = (sql, ...args) => db.prepare(sql).bind(...args);
  await db.batch([
    q("INSERT INTO users(id,display_name) VALUES(?,'Synthetic narrator fixture')", user),
    q(
      "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?,?,?)",
      user,
      user + "@example.test",
      at - 1000,
    ),
    q(
      "INSERT INTO auth_web_sessions(id,user_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?)",
      randomUUID(),
      user,
      createHash("sha256").update(token).digest("hex"),
      at - 1000,
      at + 600000,
    ),
    q(
      "INSERT INTO campaigns(id,owner_id,name) VALUES(?,?,'Synthetic narrator campaign')",
      campaign,
      user,
    ),
    q(
      "INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES(?,?,?)",
      campaign,
      user,
      at - 1000,
    ),
    q(
      "INSERT INTO campaign_rulesets(campaign_id,system,ruleset_version,sheet_version) VALUES(?,'dnd-3.5',1,1)",
      campaign,
    ),
    q(
      "INSERT INTO campaign_worlds(campaign_id,name,premise,starting_location,revision,updated_at) VALUES(?,'Frozen Vale','A ruined observatory holds an ancient mystery','Forest ridge',1,?)",
      campaign,
      at,
    ),
  ]);
  const store = createCampaignMemoryStore(db);
  assert.ok(
    await store.append(
      token,
      campaign,
      {
        operationId: randomUUID(),
        expectedBranch: 0,
        key: "observatory",
        kind: "npc",
        audience: "party",
        title: "Astronomer",
        summary:
          "The frightened astronomer trusts the party but will not explain the moving stars.",
      },
      now,
    ),
  );
  assert.ok(
    await store.append(
      token,
      campaign,
      {
        operationId: randomUUID(),
        expectedBranch: 0,
        key: "secret",
        kind: "world-fact",
        audience: "owner",
        title: "Hidden secret",
        summary: "Synthetic secret marker: sapphire-fox-hidden",
      },
      now,
    ),
  );
  const deadline = createDeadline(120000);
  try {
    const input = {
      operationId,
      expectedBranch: 0,
      action: "Describe the observatory entrance and the astronomer. Let the scene end naturally.",
    };
    // getPlatformProxy serializes arguments; AbortSignal cannot cross its Node test bridge. The deployed Worker retains native cancellation.
    const wrapped = {
      ...env,
      RULESET_EMBEDDINGS: {
        run: async (model, input, options) => {
          options?.signal?.throwIfAborted();
          const output = await env.RULESET_EMBEDDINGS.run(model, input);
          options?.signal?.throwIfAborted();
          return output;
        },
      },
    };
    const out = await executeDevelopmentTurn(wrapped, token, campaign, input, deadline, now);
    assert.equal(out.model, "@cf/openai/gpt-oss-120b");
    assert.equal(out.state, "proposed");
    assert.ok(out.narration.length > 20);
    assert.ok(!out.narration.includes("sapphire-fox-hidden"));
    assert.ok(out.usage?.outputTokens > 0);
    await assert.rejects(
      executeDevelopmentTurn(env, token, campaign, input, deadline, now),
      (e) => e.code === "TOO_MANY_REQUESTS",
    );
    assert.equal(
      await q("SELECT count(*) AS n FROM ai_development_runs WHERE campaign_id=?", campaign).first(
        "n",
      ),
      1,
    );
    assert.equal(
      await q("SELECT count(*) AS n FROM campaign_memories WHERE campaign_id=?", campaign).first(
        "n",
      ),
      2,
    );
    console.log(
      "Live fantasy narration, real provider token usage, idempotency and unchanged memory state verified.",
    );
    console.log(JSON.stringify({ model: out.model, usage: out.usage, narration: out.narration }));
  } finally {
    deadline.dispose();
  }
} finally {
  try {
    if (proxy) {
      const db = proxy.env.DB;
      await db.batch([
        db.prepare("DELETE FROM ai_development_runs WHERE campaign_id=?").bind(campaign),
        db.prepare("DELETE FROM campaign_memories WHERE campaign_id=?").bind(campaign),
        db.prepare("DELETE FROM campaign_members WHERE campaign_id=?").bind(campaign),
        db.prepare("DELETE FROM campaigns WHERE id=?").bind(campaign),
        db.prepare("DELETE FROM auth_web_sessions WHERE user_id=?").bind(user),
        db.prepare("DELETE FROM auth_identities WHERE user_id=?").bind(user),
        db.prepare("DELETE FROM users WHERE id=?").bind(user),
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
