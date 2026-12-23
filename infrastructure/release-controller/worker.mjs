import { DurableObject } from "cloudflare:workers";
import { authorizeRelease } from "../../scripts/infrastructure/release-approval.mjs";
import { findMasterCandidate, githubReader, downloadCandidate } from "./github.mjs";
import { extractProduction } from "./artifact.mjs";
import { verifyWorkerBuild } from "../../scripts/infrastructure/worker-build.mjs";
import { executeIfCompatible } from "./execution.mjs";
import { cfClient } from "./cloudflare.mjs";
import { probeVersion } from "./health.mjs";
import { compatibilityManifest } from "./compatibility.mjs";

// No public routes. Production execution requires a controller-owned verified baseline.
export class ReleaseLedger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS accepted (nonce TEXT PRIMARY KEY, tag TEXT NOT NULL UNIQUE, commit_sha TEXT NOT NULL, artifact_sha TEXT NOT NULL, approved_at INTEGER NOT NULL)",
    );
  }
  async observeMaster() {
    // A nonterminal ledger record means another execution or interrupted
    // rollout owns the target. Do not automatically start a second release.
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS rollout_state (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)",
    );
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS baseline (id INTEGER PRIMARY KEY CHECK(id=1), state TEXT NOT NULL)",
    );
    const active = this.ctx.storage.sql
      .exec("SELECT state FROM rollout_state WHERE id=1")
      .toArray()[0];
    if (active && !["complete", "rolled_back"].includes(JSON.parse(active.state).phase)) {
      return { status: "rollout_in_progress_or_recovery_required" };
    }
    let result;
    try {
      const token = await this.env.GITHUB_READ_TOKEN.get();
      result = await findMasterCandidate(githubReader(token));
      if (result.status === "waiting_owner_approval" && this.env.OWNER_RELEASE_APPROVAL) {
        const approval = JSON.parse(this.env.OWNER_RELEASE_APPROVAL);
        const claim = approval.claim;
        const bytes = await downloadCandidate(token, result.artifactId);
        const files = extractProduction(bytes, result);
        const config = JSON.parse(files.get("endless_codex/wrangler.json").toString("utf8"));
        verifyWorkerBuild("production", config);
        const expected = {
          repository: "SinLess-Games/endless-codex",
          commit: result.commit,
          environment: "production",
          artifactSha256: result.digest.slice(7),
          tag: claim.tag,
        };
        const baselineRow = this.ctx.storage.sql
          .exec("SELECT state FROM baseline WHERE id=1")
          .toArray()[0];
        const baseline = baselineRow ? JSON.parse(baselineRow.state) : null;
        const record = async (state) => {
          this.ctx.storage.sql.exec(
            "INSERT INTO rollout_state(id,state) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state",
            JSON.stringify(state),
          );
        };
        const api = cfClient(await this.env.CLOUDFLARE_PROD_TOKEN.get());
        if (this.env.ROLLOUT_ENABLED !== "true") {
          result = { ...result, status: "waiting_rollout_activation" };
        } else {
          const outcome = await executeIfCompatible({
            baseline,
            candidate: result,
            api,
            files,
            config,
            approval,
            claimRelease: async () => {
              await authorizeRelease({
                claim,
                signature: approval.signature,
                trustedPublicKey: this.env.OWNER_PUBLIC_KEY,
                expected,
                now: Date.now(),
                consumeNonce: async (nonce) =>
                  this.ctx.storage.transactionSync(() => {
                    const row = this.ctx.storage.sql
                      .exec("SELECT state FROM rollout_state WHERE id=1")
                      .toArray()[0];
                    if (row && !["complete", "rolled_back"].includes(JSON.parse(row.state).phase))
                      return false;
                    const insert = this.ctx.storage.sql
                      .exec(
                        "INSERT INTO accepted(nonce,tag,commit_sha,artifact_sha,approved_at) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING nonce",
                        nonce,
                        claim.tag,
                        claim.commit,
                        claim.artifactSha256,
                        Date.now(),
                      )
                      .toArray();
                    if (insert.length !== 1) return false;
                    this.ctx.storage.sql.exec(
                      "INSERT INTO rollout_state(id,state) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state",
                      JSON.stringify({
                        phase: "claimed",
                        commit: claim.commit,
                        previous: baseline.version,
                      }),
                    );
                    return true;
                  }),
              });
            },
            record,
            // Keep traffic mutation disabled until the controller has reviewed
            // production probe thresholds and version-attributed asset evidence.
            probe: async (version) => {
              const probe = await probeVersion(version);
              return { ...probe, verified: false };
            },
          });
          if (outcome.status === "complete") {
            this.ctx.storage.sql.exec(
              "INSERT INTO baseline(id,state) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state",
              JSON.stringify({
                version: outcome.candidate,
                manifest: compatibilityManifest(files),
                commit: result.commit,
              }),
            );
          }
          result = { ...result, ...outcome };
        }
      }
    } catch {
      result = { status: "verification_unavailable" };
    }
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS observed (id INTEGER PRIMARY KEY CHECK(id=1), result TEXT NOT NULL, checked_at INTEGER NOT NULL)",
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO observed(id,result,checked_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET result=excluded.result,checked_at=excluded.checked_at",
      JSON.stringify(result),
      Date.now(),
    );
    globalThis.console.log(JSON.stringify({ event: "release_master_observation", ...result }));
    return result;
  }
}

export default {
  async scheduled(_event, env) {
    await env.LEDGER.getByName("endless-codex-production").observeMaster();
  },
  async fetch() {
    // No callable approval API until an independently verified artifact
    // adapter and owner-only access are configured. Never trust caller claims.
    return new globalThis.Response("Release controller disabled", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  },
};
