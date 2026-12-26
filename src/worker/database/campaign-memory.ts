import {
  campaignMemoryDraftSchema,
  campaignMemorySchema,
  type CampaignMemory,
} from "@/shared/schemas/campaign-memory";
import { authenticated, eligible, sessionArgs } from "./authorization";
import { campaignRelease, requireReleaseFlags } from "./authorization-release";
import { hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
const access =
  authenticated +
  " JOIN campaigns c ON c.id=? AND c.deleted_at IS NULL JOIN campaign_members member ON member.campaign_id=c.id AND member.user_id=s.user_id AND member.joined_at<=?";
const release = requireReleaseFlags(campaignRelease);
// Memory sequence is independent of gameplay rewards. Each restore branches
// from the target checkpoint's own memory watermark, including safety saves.
const lineage = `WITH RECURSIVE memory_scope(campaign_id) AS (VALUES (?)), lineage(branch,upper) AS (
  SELECT coalesce(max(branch),0),9007199254740991 FROM campaign_memory_restores WHERE campaign_id=(SELECT campaign_id FROM memory_scope)
  UNION ALL SELECT r.parent,min(lineage.upper,r.target_sequence)
    FROM lineage JOIN campaign_memory_restores r ON r.campaign_id=(SELECT campaign_id FROM memory_scope) AND r.branch=lineage.branch
) `;
const visible = ` EXISTS(SELECT 1 FROM lineage WHERE branch=m.branch AND m.sequence<=upper)
  AND NOT EXISTS(SELECT 1 FROM campaign_memories newer WHERE newer.campaign_id=m.campaign_id AND newer.memory_key=m.memory_key AND newer.audience=m.audience
    AND newer.sequence>m.sequence AND EXISTS(SELECT 1 FROM lineage WHERE branch=newer.branch AND newer.sequence<=upper))
  AND (m.character_id IS NULL OR EXISTS(SELECT 1 FROM characters ch WHERE ch.id=m.character_id AND ch.campaign_id=m.campaign_id AND ch.deleted_at IS NULL))`;
const select =
  "m.campaign_id AS campaignId,m.sequence,m.branch,m.fingerprint,m.document,m.recorded_at AS recordedAt,m.audience,m.memory_key AS memoryKey,m.character_id AS characterId";
type Row = {
  campaignId: string;
  sequence: number;
  branch: number;
  fingerprint: string;
  document: string;
  recordedAt: number;
  audience: string;
  memoryKey: string;
  characterId: string | null;
};
async function decode(row: Row): Promise<CampaignMemory | null> {
  try {
    const memory = campaignMemorySchema.parse({
      ...JSON.parse(row.document),
      campaignId: row.campaignId,
      sequence: row.sequence,
      branch: row.branch,
      fingerprint: row.fingerprint,
      recordedAt: row.recordedAt,
    });
    if (
      memory.expectedBranch !== row.branch ||
      memory.audience !== row.audience ||
      memory.key !== row.memoryKey ||
      (memory.characterId ?? null) !== row.characterId ||
      (await memoryFingerprint(row.campaignId, row.document)) !== row.fingerprint
    )
      return null;
    return memory;
  } catch {
    return null;
  }
}
export async function memoryFingerprint(campaignId: string, document: string) {
  return hashOpaqueAuthToken(JSON.stringify([campaignId, document]));
}
export function createCampaignMemoryStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");
  return {
    async append(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = campaignMemoryDraftSchema.safeParse(raw);
      const args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const draft = parsed.data,
        document = JSON.stringify(draft);
      // The fingerprint binds the immutable draft ID and campaign; sequence
      // and branch are server-owned columns and verified separately.
      const fingerprint = await memoryFingerprint(campaignId, document);
      const db = primary();
      await db
        .prepare(
          "INSERT INTO campaign_memories(campaign_id,operation_id,sequence,branch,memory_key,character_id,audience,fingerprint,document,recorded_at,next_attempt_at) SELECT c.id,?,(SELECT coalesce(max(sequence),0)+1 FROM campaign_memories WHERE campaign_id=c.id),(SELECT coalesce(max(branch),0) FROM campaign_memory_restores WHERE campaign_id=c.id),?,?,?,? ,?,?,?" +
            access +
            eligible +
            release +
            " AND c.owner_id=s.user_id AND (SELECT count(*) FROM campaign_memories WHERE campaign_id=c.id)<5000 AND coalesce((SELECT max(branch) FROM campaign_memory_restores WHERE campaign_id=c.id),0)=? AND (? IS NULL OR EXISTS(SELECT 1 FROM characters ch WHERE ch.id=? AND ch.campaign_id=c.id AND ch.deleted_at IS NULL)) ON CONFLICT(campaign_id,operation_id) DO NOTHING",
        )
        .bind(
          draft.operationId,
          draft.key,
          draft.characterId ?? null,
          draft.audience,
          fingerprint,
          document,
          args[1],
          args[1],
          campaignId,
          args[1],
          ...args,
          ...campaignRelease,
          draft.expectedBranch,
          draft.characterId ?? null,
          draft.characterId ?? null,
        )
        .run();
      const row = await db
        .prepare(
          "SELECT " +
            select +
            access +
            " JOIN campaign_memories m ON m.campaign_id=c.id AND m.operation_id=?" +
            eligible +
            release +
            " AND c.owner_id=s.user_id AND m.branch=coalesce((SELECT max(branch) FROM campaign_memory_restores WHERE campaign_id=c.id),0)",
        )
        .bind(campaignId, args[1], draft.operationId, ...args, ...campaignRelease)
        .first<Row>();
      if (!row || row.document !== document) return null;
      return decode(row);
    },
    async list(token: string, campaignId: string, now: Date, fingerprints?: readonly string[]) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const authorized = await primary()
        .prepare("SELECT c.id" + access + eligible + release)
        .bind(campaignId, args[1], ...args, ...campaignRelease)
        .first();
      if (!authorized) return null;
      const rows = await primary()
        .prepare(
          lineage +
            "SELECT " +
            select +
            access +
            " JOIN campaign_memories m ON m.campaign_id=c.id" +
            eligible +
            release +
            " AND (m.audience='party' OR c.owner_id=s.user_id) AND " +
            visible +
            (fingerprints ? " AND m.fingerprint IN (SELECT value FROM json_each(?))" : "") +
            " ORDER BY m.sequence DESC LIMIT 50",
        )
        .bind(
          campaignId,
          campaignId,
          args[1],
          ...args,
          ...campaignRelease,
          ...(fingerprints ? [JSON.stringify(fingerprints)] : []),
        )
        .all<Row>();
      return Promise.all(rows.results.map(decode)).then((items) =>
        items.filter((m): m is CampaignMemory => m !== null),
      );
    },
    async authorized(token: string, campaignId: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      return (
        (await primary()
          .prepare(
            "SELECT c.id,c.owner_id=s.user_id AS owner,coalesce((SELECT max(branch) FROM campaign_memory_restores WHERE campaign_id=c.id),0) AS branch" +
              access +
              eligible +
              release,
          )
          .bind(campaignId, args[1], ...args, ...campaignRelease)
          .first<{ id: string; owner: number; branch: number }>()) ?? null
      );
    },
    async pending(now: Date) {
      const row = await primary()
        .prepare(
          "SELECT " +
            select +
            " FROM campaign_memories m JOIN campaigns c ON c.id=m.campaign_id AND c.deleted_at IS NULL WHERE m.indexed_at IS NULL AND m.next_attempt_at<=? AND (m.character_id IS NULL OR EXISTS(SELECT 1 FROM characters ch WHERE ch.campaign_id=m.campaign_id AND ch.id=m.character_id AND ch.deleted_at IS NULL)) ORDER BY m.next_attempt_at,m.campaign_id,m.sequence LIMIT 1",
        )
        .bind(now.getTime())
        .first<Row>();
      if (!row) return null;
      // Claim for a bounded retry interval before any remote embedding.
      const claimed = await primary()
        .prepare(
          "UPDATE campaign_memories SET next_attempt_at=? WHERE campaign_id=? AND fingerprint=? AND indexed_at IS NULL AND next_attempt_at<=? AND EXISTS(SELECT 1 FROM campaigns c WHERE c.id=campaign_memories.campaign_id AND c.deleted_at IS NULL) RETURNING fingerprint",
        )
        .bind(now.getTime() + 600000, row.campaignId, row.fingerprint, now.getTime())
        .first();
      return claimed ? decode(row) : null;
    },
    async markIndexed(memory: CampaignMemory, now: Date) {
      await primary()
        .prepare(
          "UPDATE campaign_memories SET indexed_at=? WHERE campaign_id=? AND fingerprint=? AND indexed_at IS NULL",
        )
        .bind(now.getTime(), memory.campaignId, memory.fingerprint)
        .run();
    },
  };
}
