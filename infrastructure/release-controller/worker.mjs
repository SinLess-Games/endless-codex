import { DurableObject } from "cloudflare:workers";
import { authorizeRelease } from "../../scripts/infrastructure/release-approval.mjs";

// Private controller foundation only. No production token, routes, or active
// release action. The future adapter must verify artifact/source independently.
export class ReleaseLedger extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS accepted (nonce TEXT PRIMARY KEY, tag TEXT NOT NULL UNIQUE, commit_sha TEXT NOT NULL, artifact_sha TEXT NOT NULL, approved_at INTEGER NOT NULL)",
    );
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
  async fetch() {
    // No callable approval API until an independently verified artifact
    // adapter and owner-only access are configured. Never trust caller claims.
    return new globalThis.Response("Release controller disabled", {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  },
};
