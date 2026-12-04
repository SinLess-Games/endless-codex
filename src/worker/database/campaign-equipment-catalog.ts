import { campaignEquipmentPageSchema } from "@/shared/schemas/campaign-persistence";
import { authenticated, eligible, sessionArgs } from "@/worker/database/authorization";
import { inventoryRelease, requireReleaseFlags } from "@/worker/database/authorization-release";

export function createCampaignEquipmentCatalog(binding: D1Database) {
  return {
    async list(token: string, campaignId: string, after: string, query: string, now: Date) {
      const session = await sessionArgs(token, now);
      if (!session) return null;
      const rows = await binding
        .withSession("first-primary")
        .prepare(
          "SELECT p.system,p.ruleset_version AS rulesetVersion,g.item_id AS id,g.name,g.source_key AS sourceKey" +
            authenticated +
            " JOIN campaigns c ON c.id=? AND c.deleted_at IS NULL" +
            " JOIN campaign_members m ON m.campaign_id=c.id AND m.user_id=s.user_id AND m.joined_at<=?" +
            " JOIN campaign_rulesets p ON p.campaign_id=c.id" +
            " LEFT JOIN (SELECT r.system,r.ruleset_version,r.item_id,i.name,r.source_key FROM ruleset_catalog_item_sources r" +
            " JOIN items i ON i.id=r.item_id WHERE r.item_id>? AND instr(lower(i.name),lower(?))>0) g" +
            " ON g.system=p.system AND g.ruleset_version=p.ruleset_version" +
            eligible +
            requireReleaseFlags(inventoryRelease) +
            " ORDER BY g.item_id LIMIT 51",
        )
        .bind(campaignId, session[1], after, query, ...session, ...inventoryRelease)
        .all<{
          system: string;
          rulesetVersion: number;
          id: string | null;
          name: string | null;
          sourceKey: string | null;
        }>();
      const first = rows.results[0];
      if (!first) return null;
      const items = rows.results
        .filter((row) => row.id !== null)
        .slice(0, 50)
        .map(({ id, name, sourceKey }) => ({ id, name, sourceKey }));
      return campaignEquipmentPageSchema.parse({
        system: first.system,
        rulesetVersion: first.rulesetVersion,
        items,
        next: rows.results.length > 50 ? (items.at(-1)?.id ?? null) : null,
      });
    },
  };
}
