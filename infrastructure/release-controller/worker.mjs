import { DurableObject } from "cloudflare:workers";
import { authorizeRelease } from "../../scripts/infrastructure/release-approval.mjs";
import { findMasterCandidate, githubReader } from "./github.mjs";

// No public route or active release action. Only the independent observer runs.
export class ReleaseLedger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS accepted (nonce TEXT PRIMARY KEY, tag TEXT NOT NULL UNIQUE, commit_sha TEXT NOT NULL, artifact_sha TEXT NOT NULL, approved_at INTEGER NOT NULL)",
    );
  }
  async observeMaster() {
    let result;
    try {
      const token = await this.env.GITHUB_READ_TOKEN.get();
      result = await findMasterCandidate(githubReader(token));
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
  async acceptVerifiedRelease(claim, signature, expected) {
    if (!this.env.OWNER_PUBLIC_KEY) throw new Error("Owner key not enrolled.");
    return authorizeRelease({
      claim,
      signature,
      expected,
      trustedPublicKey: this.env.OWNER_PUBLIC_KEY,
      now: Date.now(),
      consumeNonce: async (nonce) => {
        const result = this.ctx.storage.sql.exec(
          "INSERT INTO accepted(nonce, tag, commit_sha, artifact_sha, approved_at) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING nonce",
          nonce,
          claim.tag,
          claim.commit,
          claim.artifactSha256,
          Date.now(),
        );
        return result.toArray().length === 1;
      },
    });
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
