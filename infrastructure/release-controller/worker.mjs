import { DurableObject } from "cloudflare:workers";
import { authorizeRelease } from "../../scripts/infrastructure/release-approval.mjs";
import {
  findMasterCandidate,
  githubReader,
  downloadCandidate,
  verifyProtectedMaster,
  protectedMasterAccess,
} from "./github.mjs";
import { extractProduction } from "./artifact.mjs";
import { verifyWorkerBuild } from "../../scripts/infrastructure/worker-build.mjs";
import { executeIfCompatible } from "./execution.mjs";
import { cfClient, currentStable } from "./cloudflare.mjs";
import { probeRelease } from "./health.mjs";
import { compatibilityManifest } from "./compatibility.mjs";
import { rollbackOwned } from "./rollout.mjs";

// No public routes. Production execution requires a controller-owned verified baseline.
export class ReleaseLedger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS accepted (nonce TEXT PRIMARY KEY, tag TEXT NOT NULL UNIQUE, commit_sha TEXT NOT NULL, artifact_sha TEXT NOT NULL, approved_at INTEGER NOT NULL)",
    );
  }
  async observeMaster() {
    // Serialize the entire async observation in a single Durable Object.
    if (this.running) return { status: "observation_in_progress" };
    this.running = true;
    try {
      const result = await this.observeExclusive();
      this.writeObservation(result);
      return result;
    } finally {
      this.running = false;
    }
  }
  async observeExclusive() {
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
    const record = async (state) => {
      this.ctx.storage.sql.exec(
        "INSERT INTO rollout_state(id,state) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state",
        JSON.stringify(state),
      );
    };
    const baselineRow = this.ctx.storage.sql
      .exec("SELECT state FROM baseline WHERE id=1")
      .toArray()[0];
    const baseline = baselineRow ? JSON.parse(baselineRow.state) : null;
    if (active && !["complete", "rolled_back"].includes(JSON.parse(active.state).phase)) {
      const state = JSON.parse(active.state);
      if (!baseline || baseline.version !== state.previous || this.env.ROLLOUT_ENABLED !== "true")
        return { status: "rollout_in_progress_or_recovery_required" };
      try {
        await rollbackOwned({
          ...state,
          api: cfClient(await this.env.CLOUDFLARE_PROD_TOKEN.get()),
          record,
          probe: (version) => probeRelease(version, baseline.manifest),
        });
        return { status: "interrupted_rollout_restored" };
      } catch {
        return { status: "rollback_unverified" };
      }
    }
    let result;
    try {
      const token = await this.env.GITHUB_READ_TOKEN.get();
      result = await findMasterCandidate(githubReader(token));
      if (result.commit) {
        globalThis.console.log(
          JSON.stringify({
            event: "release_protection_access",
            verified: await protectedMasterAccess(githubReader(token), result.commit),
          }),
        );
      }

      if (result.status === "waiting_owner_approval") {
        if (baseline?.commit === result.commit)
          return { status: "already_deployed", commit: result.commit };
        const protectedMaster =
          this.env.PROTECTED_MASTER_AUTO === "true" &&
          (await verifyProtectedMaster(githubReader(token), result.commit));
        const approval = this.env.OWNER_RELEASE_APPROVAL
          ? JSON.parse(this.env.OWNER_RELEASE_APPROVAL)
          : null;
        if (!protectedMaster && !approval) return { ...result, status: "waiting_owner_approval" };
        const claim = approval?.claim;

        const bytes = await downloadCandidate(token, result.artifactId);
        const files = extractProduction(bytes, result);
        const config = JSON.parse(files.get("endless_codex/wrangler.json").toString("utf8"));
        verifyWorkerBuild("production", config);
        const expected = {
          repository: "SinLess-Games/endless-codex",
          commit: result.commit,
          environment: "production",
          artifactSha256: result.digest.slice(7),
          tag: claim?.tag,
        };
        const api = cfClient(await this.env.CLOUDFLARE_PROD_TOKEN.get());
        // Explicit operator-provisioned, one-time enrollment. Never derive
        // the trusted baseline merely from the current workflow artifact.
        // The live provider version is independently pinned in private
        // controller configuration and the signed approval binds the exact archive.
        if (!baseline && this.env.BASELINE_ENROLLMENT_VERSION && approval) {
          const enrolledVersion = this.env.BASELINE_ENROLLMENT_VERSION;
          const manifest = compatibilityManifest(files);
          if (
            (await currentStable(api)) !== enrolledVersion ||
            !(await probeRelease(enrolledVersion, manifest)).verified
          )
            return { status: "baseline_enrollment_unverified" };
          const live = await api("/workers/scripts/endless-codex/versions/" + enrolledVersion);
          if (
            live?.id !== enrolledVersion ||
            live.annotations?.["workers/message"] !== "Verified master " + result.commit
          )
            return { status: "baseline_provenance_unverified" };
          await authorizeRelease({
            claim,
            signature: approval.signature,
            trustedPublicKey: this.env.OWNER_PUBLIC_KEY,
            expected,
            now: Date.now(),
            consumeNonce: async (nonce) =>
              this.ctx.storage.transactionSync(() => {
                if (
                  this.ctx.storage.sql.exec("SELECT state FROM baseline WHERE id=1").toArray()
                    .length
                )
                  return false;
                const row = this.ctx.storage.sql
                  .exec(
                    "INSERT INTO accepted(nonce,tag,commit_sha,artifact_sha,approved_at) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING nonce",
                    nonce,
                    claim.tag,
                    claim.commit,
                    claim.artifactSha256,
                    Date.now(),
                  )
                  .toArray();
                if (row.length !== 1) return false;
                this.ctx.storage.sql.exec(
                  "INSERT INTO baseline(id,state) VALUES(1,?)",
                  JSON.stringify({ version: enrolledVersion, commit: result.commit, manifest }),
                );
                return true;
              }),
          });
          return { status: "baseline_enrolled", commit: result.commit, version: enrolledVersion };
        }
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
              // Recheck the ref and immutable artifact, immediately before
              // claiming; a pending or newer push may have superseded this one.
              const latest = await findMasterCandidate(githubReader(token));
              if (
                latest.commit !== result.commit ||
                latest.artifactId !== result.artifactId ||
                latest.digest !== result.digest
              )
                throw new Error("Candidate superseded.");
              if (protectedMaster) {
                if (!(await verifyProtectedMaster(githubReader(token), result.commit)))
                  throw new Error("Master protection changed.");
                const accepted = this.ctx.storage.transactionSync(() => {
                  const row = this.ctx.storage.sql
                    .exec("SELECT state FROM rollout_state WHERE id=1")
                    .toArray()[0];
                  if (row && !["complete", "rolled_back"].includes(JSON.parse(row.state).phase))
                    return false;
                  const inserted = this.ctx.storage.sql
                    .exec(
                      "INSERT INTO accepted(nonce,tag,commit_sha,artifact_sha,approved_at) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING nonce",
                      "master:" + result.commit,
                      "master:" + result.commit,
                      result.commit,
                      result.digest.slice(7),
                      Date.now(),
                    )
                    .toArray();
                  if (inserted.length !== 1) return false;
                  this.ctx.storage.sql.exec(
                    "INSERT INTO rollout_state(id,state) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state",
                    JSON.stringify({
                      phase: "claimed",
                      commit: result.commit,
                      previous: baseline.version,
                    }),
                  );
                  return true;
                });
                if (!accepted) throw new Error("Release already claimed.");
                return;
              }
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
            record: async (state) => {
              if (state.phase !== "complete") return record(state);
              this.ctx.storage.transactionSync(() => {
                this.ctx.storage.sql.exec(
                  "INSERT INTO baseline(id,state) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state",
                  JSON.stringify({
                    version: state.candidate,
                    commit: result.commit,
                    manifest: compatibilityManifest(files),
                  }),
                );
                this.ctx.storage.sql.exec(
                  "INSERT INTO rollout_state(id,state) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET state=excluded.state",
                  JSON.stringify(state),
                );
              });
            },
            probe: (version) => probeRelease(version, baseline.manifest),
          });
          result = { ...result, ...outcome };
        }
      }
    } catch {
      result = { status: "verification_unavailable" };
    }
    return result;
  }
  writeObservation(result) {
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS observed (id INTEGER PRIMARY KEY CHECK(id=1), result TEXT NOT NULL, checked_at INTEGER NOT NULL)",
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO observed(id,result,checked_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET result=excluded.result,checked_at=excluded.checked_at",
      JSON.stringify(result),
      Date.now(),
    );
    globalThis.console.log(JSON.stringify({ event: "release_master_observation", ...result }));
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
