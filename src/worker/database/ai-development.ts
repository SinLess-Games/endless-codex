import { authenticated, eligible, sessionArgs } from "./authorization";
import { requireReleaseFlags } from "./authorization-release";
const flags = ["campaigns"] as const;
const scope =
  authenticated +
  " JOIN campaigns c ON c.id=? AND c.owner_id=s.user_id AND c.deleted_at IS NULL JOIN campaign_members m ON m.campaign_id=c.id AND m.user_id=s.user_id AND m.joined_at<=?";
const release = requireReleaseFlags(flags);
export function createDevelopmentAiRuns(db: D1Database) {
  const primary = () => db.withSession("first-primary");
  return {
    async reserve(
      token: string,
      campaignId: string,
      operationId: string,
      branch: number,
      requestHash: string,
      now: Date,
    ) {
      const args = await sessionArgs(token, now);
      if (!args) return false;
      // A small project-wide development allowance, not player credits. Atomic
      // admission and operation ID prevent duplicate calls across concurrent retries.
      const day = now.toISOString().slice(0, 10);
      const row = await primary()
        .prepare(
          "INSERT INTO ai_development_runs(campaign_id,operation_id,user_id,day,request_hash,state,created_at) SELECT c.id,?,s.user_id,?,?,'started',?" +
            scope +
            eligible +
            release +
            " AND coalesce((SELECT max(branch) FROM campaign_memory_restores WHERE campaign_id=c.id),0)=? AND (SELECT count(*) FROM ai_development_runs WHERE day=?)<10 ON CONFLICT(campaign_id,operation_id) DO NOTHING RETURNING operation_id",
        )
        .bind(
          operationId,
          day,
          requestHash,
          args[1],
          campaignId,
          args[1],
          ...args,
          ...flags,
          branch,
          day,
        )
        .first();
      return !!row;
    },
    async finish(
      campaignId: string,
      operationId: string,
      usage: { inputTokens: number; outputTokens: number } | null,
      success: boolean,
    ) {
      await primary()
        .prepare(
          "UPDATE ai_development_runs SET state=?,input_tokens=?,output_tokens=? WHERE campaign_id=? AND operation_id=? AND state='started'",
        )
        .bind(
          success ? "completed" : "failed",
          usage?.inputTokens ?? null,
          usage?.outputTokens ?? null,
          campaignId,
          operationId,
        )
        .run();
    },
  };
}
