import {
  gameplayActionDraftSchema,
  gameplayApprovalSchema,
  gameplayRollSchema,
  gameplayResultSchema,
} from "@/shared/schemas/gameplay-actions";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { campaignCheckEngine } from "@/shared/rules-engine/action-engine";
import { createCampaignPersistenceStore } from "./campaign-persistence";
import { memoryFingerprint } from "./campaign-memory";
import { authenticated, eligible, sessionArgs } from "./authorization";
import { characterRelease, requireReleaseFlags } from "./authorization-release";
import { campaignMemoryDraftSchema } from "@/shared/schemas/campaign-memory";
const branch =
  "coalesce((SELECT max(branch) FROM campaign_memory_restores WHERE campaign_id=c.id),0)";
const member =
  authenticated +
  " JOIN campaigns c ON c.id=? AND c.deleted_at IS NULL JOIN campaign_members m ON m.campaign_id=c.id AND m.user_id=s.user_id AND m.joined_at<=?";
const character =
  " JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL JOIN character_sheets sh ON sh.character_id=ch.id";
const release = requireReleaseFlags(characterRelease);
const rowColumns =
  "a.operation_id AS operationId,a.character_id AS characterId,a.branch,a.sheet_revision AS sheetRevision,a.statistic,a.action,a.difficulty,a.result,a.approved_by AS approvedBy";
type Row = {
  operationId: string;
  characterId: string;
  branch: number;
  sheetRevision: number;
  statistic: string;
  action: string;
  difficulty: number | null;
  result: string | null;
  approvedBy: string | null;
};
export function secureD20() {
  // Rejection sampling avoids modulo bias over the 32-bit generator range.
  const word = new Uint32Array(1);
  do {
    crypto.getRandomValues(word);
  } while (word[0] >= 4294967280);
  return (word[0] % 20) + 1;
}
export function createCampaignActionChecks(binding: D1Database, roll = secureD20) {
  const primary = () => binding.withSession("first-primary");
  async function get(token: string, campaignId: string, op: string, now: Date, ownerOnly = false) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    return primary()
      .prepare(
        "SELECT " +
          rowColumns +
          member +
          " JOIN campaign_action_checks a ON a.campaign_id=c.id AND a.operation_id=? JOIN characters ch ON ch.id=a.character_id AND ch.campaign_id=c.id AND ch.deleted_at IS NULL" +
          eligible +
          release +
          " AND " +
          branch +
          "=a.branch AND " +
          (ownerOnly ? "c.owner_id=s.user_id" : "a.actor_id=s.user_id AND ch.owner_id=s.user_id"),
      )
      .bind(campaignId, args[1], op, ...args, ...characterRelease)
      .first<Row>();
  }
  return {
    async submit(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = gameplayActionDraftSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const d = parsed.data;
      const sheet = await createCampaignPersistenceStore(binding).readSheet(
        token,
        campaignId,
        d.characterId,
        now,
      );
      if (!sheet || sheet.revision !== d.expectedRevision) return null;
      const stats = campaignRulesEngine.evaluate(
        {
          system: sheet.system,
          rulesetVersion: sheet.rulesetVersion,
          sheetVersion: sheet.sheetVersion,
        },
        sheet.sheet,
      );
      if (!stats || !campaignCheckEngine.resolve(stats, d.statistic, 10, 10)) return null;
      await primary()
        .prepare(
          "INSERT INTO campaign_action_checks(campaign_id,operation_id,character_id,actor_id,branch,sheet_revision,statistic,action,created_at) SELECT c.id,?,ch.id,s.user_id,?,sh.revision,?,?,?" +
            member +
            character +
            eligible +
            release +
            " AND ch.owner_id=s.user_id AND sh.revision=? AND " +
            branch +
            "=? AND (SELECT count(*) FROM campaign_action_checks WHERE campaign_id=c.id)<5000 ON CONFLICT(campaign_id,operation_id) DO NOTHING",
        )
        .bind(
          d.operationId,
          d.expectedBranch,
          d.statistic,
          d.action,
          args[1],
          campaignId,
          args[1],
          d.characterId,
          ...args,
          ...characterRelease,
          d.expectedRevision,
          d.expectedBranch,
        )
        .run();
      const row = await get(token, campaignId, d.operationId, now);
      if (
        !row ||
        row.characterId !== d.characterId ||
        row.sheetRevision !== d.expectedRevision ||
        row.statistic !== d.statistic ||
        row.action !== d.action ||
        row.branch !== d.expectedBranch
      )
        return null;
      return row;
    },
    async approve(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = gameplayApprovalSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const { operationId, difficulty } = parsed.data;
      await primary()
        .prepare(
          "UPDATE campaign_action_checks AS a SET difficulty=?,approved_by=(SELECT owner_id FROM campaigns WHERE id=a.campaign_id) WHERE a.campaign_id=? AND a.operation_id=? AND a.difficulty IS NULL AND a.result IS NULL AND EXISTS(SELECT 1" +
            member +
            " JOIN characters ch ON ch.id=a.character_id AND ch.campaign_id=c.id AND ch.deleted_at IS NULL JOIN character_sheets sh ON sh.character_id=ch.id" +
            eligible +
            release +
            " AND c.id=a.campaign_id AND c.owner_id=s.user_id AND sh.revision=a.sheet_revision AND " +
            branch +
            "=a.branch AND ch.owner_id=a.actor_id AND EXISTS(SELECT 1 FROM campaign_members p WHERE p.campaign_id=c.id AND p.user_id=a.actor_id))",
        )
        .bind(
          difficulty,
          campaignId,
          operationId,
          campaignId,
          args[1],
          ...args,
          ...characterRelease,
        )
        .run();
      const row = await get(token, campaignId, operationId, now, true);
      return row?.difficulty === difficulty ? row : null;
    },
    async pending(token: string, campaignId: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      if (
        !(await primary()
          .prepare("SELECT c.id" + member + eligible + release)
          .bind(campaignId, args[1], ...args, ...characterRelease)
          .first())
      )
        return null;
      const rows = await primary()
        .prepare(
          "SELECT " +
            rowColumns +
            member +
            " JOIN campaign_action_checks a ON a.campaign_id=c.id JOIN characters ch ON ch.id=a.character_id AND ch.campaign_id=c.id AND ch.deleted_at IS NULL" +
            eligible +
            release +
            " AND " +
            branch +
            "=a.branch AND (c.owner_id=s.user_id OR (a.actor_id=s.user_id AND ch.owner_id=s.user_id)) AND a.result IS NULL ORDER BY a.created_at DESC LIMIT 50",
        )
        .bind(campaignId, args[1], ...args, ...characterRelease)
        .all<Row>();
      return rows.results;
    },
    async resolve(token: string, campaignId: string, raw: unknown, now: Date) {
      const parsed = gameplayRollSchema.safeParse(raw),
        args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const { operationId } = parsed.data,
        row = await get(token, campaignId, operationId, now);
      if (!row || row.difficulty === null || !row.approvedBy) return null;
      if (row.result) return gameplayResultSchema.parse(JSON.parse(row.result));
      const persisted = await createCampaignPersistenceStore(binding).readSheet(
        token,
        campaignId,
        row.characterId,
        now,
      );
      if (!persisted || persisted.revision !== row.sheetRevision) return null;
      const stats = campaignRulesEngine.evaluate(
        {
          system: persisted.system,
          rulesetVersion: persisted.rulesetVersion,
          sheetVersion: persisted.sheetVersion,
        },
        persisted.sheet,
      );
      if (!stats) return null;
      const check = campaignCheckEngine.resolve(stats, row.statistic, row.difficulty, roll());
      if (!check) return null;
      const result = {
        operationId,
        characterId: row.characterId,
        branch: row.branch,
        sheetRevision: row.sheetRevision,
        statistic: row.statistic,
        ...check,
      };
      const memory = campaignMemoryDraftSchema.parse({
        operationId,
        expectedBranch: row.branch,
        key: "action-" + operationId,
        kind: "story-event",
        audience: "party",
        title: "Confirmed gameplay check",
        summary: row.action + " — check result: " + check.outcome,
        characterId: row.characterId,
      });
      const document = JSON.stringify(memory),
        fingerprint = await memoryFingerprint(campaignId, document);
      // Commit receipt and memory atomically. Only the winning UPDATE may publish
      // a memory. The exact serialized receipt distinguishes concurrent rolls.
      const db = primary(),
        serialized = JSON.stringify(result);
      await db.batch([
        db
          .prepare(
            "UPDATE campaign_action_checks AS a SET result=?,resolved_at=? WHERE a.campaign_id=? AND a.operation_id=? AND a.result IS NULL AND a.difficulty=? AND EXISTS(SELECT 1" +
              member +
              character +
              eligible +
              release +
              " AND c.id=a.campaign_id AND ch.id=a.character_id AND ch.owner_id=s.user_id AND a.actor_id=s.user_id AND sh.revision=a.sheet_revision AND " +
              branch +
              "=a.branch AND a.approved_by=c.owner_id AND (SELECT count(*) FROM campaign_memories WHERE campaign_id=c.id)<5000)",
          )
          .bind(
            serialized,
            args[1],
            campaignId,
            operationId,
            row.difficulty,
            campaignId,
            args[1],
            row.characterId,
            ...args,
            ...characterRelease,
          ),
        db
          .prepare(
            "INSERT INTO campaign_memories(campaign_id,operation_id,sequence,branch,memory_key,character_id,audience,fingerprint,document,recorded_at,next_attempt_at) SELECT a.campaign_id,a.operation_id,(SELECT coalesce(max(sequence),0)+1 FROM campaign_memories WHERE campaign_id=a.campaign_id),a.branch,?,a.character_id,'party',?,?,?,? FROM campaign_action_checks a WHERE a.campaign_id=? AND a.operation_id=? AND a.result=? AND a.resolved_at=? AND changes()=1",
          )
          .bind(
            memory.key,
            fingerprint,
            document,
            args[1],
            args[1],
            campaignId,
            operationId,
            serialized,
            args[1],
          ),
      ]);
      const saved = await get(token, campaignId, operationId, now);
      return saved?.result ? gameplayResultSchema.parse(JSON.parse(saved.result)) : null;
    },
  };
}
