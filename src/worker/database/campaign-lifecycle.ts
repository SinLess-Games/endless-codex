import { authenticated, eligible, sessionArgs } from "@/worker/database/authorization";
import {
  campaignRelease,
  characterRelease,
  requireReleaseFlags,
} from "@/worker/database/authorization-release";

export const gameplayRecoveryWindowMs = 30 * 24 * 60 * 60 * 1000;

type Action = "delete" | "recover";
type Entry = { id: string; name: string; deletedAt: number | null };
type RecoveryScope = { kind: "campaign" } | { kind: "character"; campaignId: string };
const member =
  " JOIN campaign_members m ON m.campaign_id=c.id AND m.user_id=s.user_id AND m.joined_at<=?";
const campaignScope = " JOIN campaigns c ON c.owner_id=s.user_id" + member;
const characterScope =
  " JOIN campaigns c ON c.id=? AND c.deleted_at IS NULL" +
  member +
  " JOIN characters ch ON ch.campaign_id=c.id AND ch.owner_id=s.user_id";

function notTombstoned(alias: "c" | "ch") {
  const campaign = alias === "c";
  return (
    " AND NOT EXISTS(SELECT 1 FROM gameplay_deletion_tombstones t WHERE t.kind='" +
    (campaign ? "campaign" : "character") +
    "' AND t.entity_id=" +
    alias +
    ".id)"
  );
}
const projection = "id,name,deleted_at AS deletedAt";
const view = (row: Entry) => ({
  ...row,
  recoveryUntil: row.deletedAt === null ? null : row.deletedAt + gameplayRecoveryWindowMs,
});

export function createCampaignLifecycleStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");

  async function list(scope: RecoveryScope, token: string, after: string, now: Date) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    const at = args[1];
    const character = scope.kind === "character";
    const row = character ? "ch" : "c";
    const flags = character ? characterRelease : campaignRelease;
    const rows = await primary()
      .prepare(
        "SELECT " +
          row +
          ".id," +
          row +
          ".name," +
          row +
          ".deleted_at AS deletedAt" +
          authenticated +
          (character ? characterScope : campaignScope) +
          eligible +
          requireReleaseFlags(flags) +
          notTombstoned(row) +
          " AND " +
          row +
          ".deleted_at>? AND " +
          row +
          ".deleted_at<=?" +
          " AND " +
          row +
          ".id>? ORDER BY " +
          row +
          ".id LIMIT 51",
      )
      .bind(
        ...(character ? [scope.campaignId, at] : [at]),
        ...args,
        ...flags,
        at - gameplayRecoveryWindowMs,
        at,
        after,
      )
      .all<Entry>();
    const items = rows.results.slice(0, 50).map(view);
    return { items, next: rows.results.length > 50 ? (items.at(-1)?.id ?? null) : null };
  }

  async function change(
    scope: RecoveryScope,
    targetId: string,
    action: Action,
    token: string,
    now: Date,
  ) {
    const args = await sessionArgs(token, now);
    if (!args) return null;
    const at = args[1];
    const character = scope.kind === "character";
    const table = character ? "characters" : "campaigns";
    const row = character ? "ch" : "c";
    const flags = character ? characterRelease : campaignRelease;
    const guard = action === "delete" ? " deleted_at IS NULL" : " deleted_at>? AND deleted_at<=?";
    const changed = await primary()
      .prepare(
        "UPDATE " +
          table +
          " SET deleted_at=?,updated_at=? WHERE id=? AND" +
          guard +
          " AND EXISTS(SELECT 1" +
          authenticated +
          (character ? characterScope : campaignScope) +
          eligible +
          requireReleaseFlags(flags) +
          notTombstoned(row) +
          " AND " +
          row +
          ".id=" +
          table +
          ".id)" +
          " RETURNING " +
          projection,
      )
      .bind(
        action === "delete" ? at : null,
        at,
        targetId,
        ...(action === "recover" ? [at - gameplayRecoveryWindowMs, at] : []),
        ...(character ? [scope.campaignId, at] : [at]),
        ...args,
        ...flags,
      )
      .first<Entry>();
    return changed ? view(changed) : null;
  }

  return { list, change };
}
