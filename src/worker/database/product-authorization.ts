import { authenticated, eligible, sessionArgs } from "@/worker/database/authorization";
import { campaignAuthorityClause } from "@/worker/database/campaign-authority-clause";
import {
  campaignRelease,
  characterRelease,
  inventoryRelease,
  requireReleaseFlags,
} from "@/worker/database/authorization-release";

const campaignScope =
  " JOIN campaign_members m ON m.user_id = s.user_id AND m.campaign_id = ? AND m.joined_at <= ?" +
  " JOIN campaigns c ON c.id = m.campaign_id AND c.deleted_at IS NULL";
const pageSize = 50;

function page<T extends { id: string }>(rows: T[]) {
  const items = rows.slice(0, pageSize);
  return { items, next: rows.length > pageSize ? (items.at(-1)?.id ?? null) : null };
}

/** The data itself is selected through the current session and resource policy.
 * No separate “check permission, then fetch by ID” gap, replicas, or caching. */
export function createProductAuthorization(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");
  return {
    async campaign(token: string, campaign: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      return primary()
        .prepare(
          "SELECT c.id, c.name" +
            authenticated +
            campaignScope +
            eligible +
            requireReleaseFlags(campaignRelease),
        )
        .bind(campaign, args[1], ...args, ...campaignRelease)
        .first<{ id: string; name: string }>();
    },
    async listCampaigns(token: string, after: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const { results } = await primary()
        .prepare(
          "SELECT c.id,c.name" +
            authenticated +
            " LEFT JOIN (campaign_members m JOIN campaigns c ON c.id = m.campaign_id AND c.deleted_at IS NULL)" +
            " ON m.user_id = s.user_id AND m.joined_at <= ? AND m.campaign_id > ?" +
            eligible +
            requireReleaseFlags(campaignRelease) +
            " ORDER BY c.id LIMIT ?",
        )
        .bind(args[1], after, ...args, ...campaignRelease, pageSize + 1)
        .all<{ id: string | null; name: string | null }>();
      if (!results.length) return null;
      return page(
        results.flatMap((row) =>
          row.id !== null && row.name !== null ? [{ id: row.id, name: row.name }] : [],
        ),
      );
    },
    async ownCharacters(token: string, campaign: string, after: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const { results } = await primary()
        .prepare(
          "SELECT ch.id, ch.name" +
            authenticated +
            campaignScope +
            " LEFT JOIN characters ch ON ch.campaign_id = c.id AND ch.owner_id = s.user_id AND ch.deleted_at IS NULL AND ch.id > ?" +
            eligible +
            requireReleaseFlags(characterRelease) +
            " ORDER BY ch.id LIMIT ?",
        )
        .bind(campaign, args[1], after, ...args, ...characterRelease, pageSize + 1)
        .all<{ id: string | null; name: string | null }>();
      if (!results.length) return null;
      return page(
        results.flatMap((row) =>
          row.id !== null && row.name !== null ? [{ id: row.id, name: row.name }] : [],
        ),
      );
    },
    async inventory(token: string, campaign: string, character: string, after: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const at = args[1];
      const { results } = await primary()
        .prepare(
          "SELECT ci.id, ci.item_id AS itemId, ci.quantity, item.name AS name" +
            authenticated +
            campaignScope +
            " JOIN characters ch ON ch.id = ? AND ch.campaign_id = c.id AND ch.deleted_at IS NULL" +
            " LEFT JOIN character_inventory ci ON ci.character_id = ch.id AND ci.id > ?" +
            " LEFT JOIN items item ON item.id = ci.item_id" +
            eligible +
            " AND (ch.owner_id = s.user_id OR " +
            campaignAuthorityClause("s.user_id", "inventory") +
            ")" +
            requireReleaseFlags(inventoryRelease) +
            " ORDER BY ci.id LIMIT ?",
        )
        .bind(
          campaign,
          at,
          character,
          after,
          ...args,
          at,
          at,
          at,
          ...inventoryRelease,
          pageSize + 1,
        )
        .all<{
          id: string | null;
          itemId: string | null;
          quantity: number | null;
          name: string | null;
        }>();
      if (!results.length) return null;
      return page(
        results.flatMap((row) =>
          row.id !== null && row.itemId !== null && row.quantity !== null && row.name !== null
            ? [{ id: row.id, itemId: row.itemId, quantity: row.quantity, name: row.name }]
            : [],
        ),
      );
    },
  };
}
