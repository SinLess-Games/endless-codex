import {
  grantCampaignExperienceSchema,
  grantCampaignItemSchema,
  grantCampaignCurrencySchema,
  type campaignCoinSchema,
} from "@/shared/schemas/campaign-persistence";
import { authenticated, eligible, sessionArgs } from "@/worker/database/authorization";
import {
  characterRelease,
  inventoryRelease,
  requireReleaseFlags,
} from "@/worker/database/authorization-release";
import { campaignAuthorityClause } from "@/worker/database/campaign-authority-clause";

const membership =
  " JOIN campaigns c ON c.id=? AND c.deleted_at IS NULL" +
  " JOIN campaign_members m ON m.campaign_id=c.id AND m.user_id=s.user_id AND m.joined_at<=?";
const grantsRewards = " AND " + campaignAuthorityClause("s.user_id", "rewards");
const projection = `e.operation_id AS operationId,e.sequence,e.kind,e.character_id AS characterId,
  e.amount,e.resulting_experience AS experience,e.resulting_sheet_revision AS sheetRevision,
  e.item_id AS itemId,e.denomination,e.resulting_balance AS balance,e.recorded_at AS recordedAt`;

const activeTimeline = `WITH RECURSIVE restore_scope(campaign_id) AS (VALUES (?)), lineage(branch,upper) AS (
  SELECT coalesce(max(sequence),0), 9007199254740991 FROM campaign_restore_runs WHERE campaign_id=(SELECT campaign_id FROM restore_scope)
  UNION ALL
  SELECT run.parent_sequence,min(lineage.upper,run.target_event_sequence)
  FROM lineage JOIN campaign_restore_runs run ON run.campaign_id=(SELECT campaign_id FROM restore_scope) AND run.sequence=lineage.branch
), live_ranges AS (
  SELECT coalesce(run.previous_event_sequence,0) AS lower,lineage.upper
  FROM lineage LEFT JOIN campaign_restore_runs run ON run.campaign_id=(SELECT campaign_id FROM restore_scope) AND run.sequence=lineage.branch
) `;

type Reward = {
  operationId: string;
  sequence: number;
  kind: "grant-experience" | "grant-item" | "grant-currency";
  characterId: string;
  amount: number;
  experience: number | null;
  sheetRevision: number | null;
  itemId: string | null;
  denomination: (typeof campaignCoinSchema.options)[number] | null;
  balance: number | null;
  recordedAt: number;
};

export function createCampaignGameplayStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");
  async function grantMaterial(
    token: string,
    campaignId: string,
    kind: "grant-item" | "grant-currency",
    raw: unknown,
    now: Date,
  ) {
    const input = (
      kind === "grant-item" ? grantCampaignItemSchema : grantCampaignCurrencySchema
    ).safeParse(raw);
    const args = await sessionArgs(token, now);
    if (!input.success || !args) return { state: "missing" } as const;
    const { operationId, characterId, amount } = input.data;
    const itemId = "itemId" in input.data ? input.data.itemId : null;
    const denomination = "denomination" in input.data ? input.data.denomination : null;
    const isItem = kind === "grant-item";
    const asset = itemId ?? denomination;
    if (!asset) return { state: "missing" } as const;
    const at = args[1];
    const db = primary();
    const balance = isItem
      ? "coalesce((SELECT sum(quantity) FROM character_inventory WHERE character_id=ch.id AND item_id=?),0)"
      : "coalesce((SELECT balance FROM character_coin_balances WHERE character_id=ch.id AND denomination=?),0)";
    const catalog = isItem
      ? " AND EXISTS(SELECT 1 FROM ruleset_catalog_items lr WHERE lr.system=p.system AND lr.ruleset_version=p.ruleset_version AND lr.item_id=?)"
      : "";
    const [written, receipt] = await db.batch<Reward>([
      db
        .prepare(
          "WITH candidate AS (SELECT c.id AS campaign_id,s.user_id AS actor_id,ch.id AS character_id," +
            balance +
            " AS previous" +
            authenticated +
            membership +
            " JOIN campaign_rulesets p ON p.campaign_id=c.id" +
            " JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL" +
            " JOIN campaign_members recipient ON recipient.campaign_id=c.id AND recipient.user_id=ch.owner_id AND recipient.joined_at<=?" +
            " JOIN character_sheets sh ON sh.character_id=ch.id" +
            eligible +
            requireReleaseFlags(inventoryRelease) +
            grantsRewards +
            catalog +
            ")" +
            " INSERT INTO campaign_gameplay_events(campaign_id,operation_id,sequence,kind,actor_id,character_id,amount,item_id,denomination,resulting_balance,recorded_at)" +
            " SELECT x.campaign_id,?,(SELECT coalesce(max(sequence),0)+1 FROM campaign_gameplay_events WHERE campaign_id=x.campaign_id),?," +
            " x.actor_id,x.character_id,?,?,?,x.previous+?,? FROM candidate x WHERE x.previous BETWEEN 0 AND ?-?" +
            " ON CONFLICT(campaign_id,operation_id) DO NOTHING RETURNING operation_id AS operationId",
        )
        .bind(
          asset,
          campaignId,
          at,
          characterId,
          at,
          ...args,
          ...inventoryRelease,
          at,
          at,
          at,
          ...(isItem ? [asset] : []),
          operationId,
          kind,
          amount,
          itemId,
          denomination,
          amount,
          at,
          isItem ? 999999 : 999999999,
          amount,
        ),
      db
        .prepare(
          "SELECT " +
            projection +
            authenticated +
            membership +
            " JOIN campaign_gameplay_events e ON e.campaign_id=c.id AND e.operation_id=? AND e.actor_id=s.user_id" +
            eligible +
            requireReleaseFlags(inventoryRelease) +
            grantsRewards,
        )
        .bind(campaignId, at, operationId, ...args, ...inventoryRelease, at, at, at),
    ]);
    const event = receipt?.results[0];
    if (!event) return { state: "missing" } as const;
    if (
      event.kind !== kind ||
      event.characterId !== characterId ||
      event.amount !== amount ||
      event.itemId !== itemId ||
      event.denomination !== denomination
    ) {
      return { state: "conflict" } as const;
    }
    return { state: written?.results.length === 1 ? "granted" : "already-granted", event } as const;
  }

  return {
    grantItem: (token: string, campaignId: string, raw: unknown, now: Date) =>
      grantMaterial(token, campaignId, "grant-item", raw, now),
    grantCurrency: (token: string, campaignId: string, raw: unknown, now: Date) =>
      grantMaterial(token, campaignId, "grant-currency", raw, now),

    async coins(token: string, campaignId: string, characterId: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const result = await primary()
        .prepare(
          "SELECT b.denomination,b.balance" +
            authenticated +
            membership +
            " JOIN characters ch ON ch.id=? AND ch.campaign_id=c.id AND ch.owner_id=s.user_id AND ch.deleted_at IS NULL" +
            " LEFT JOIN character_coin_balances b ON b.character_id=ch.id" +
            eligible +
            requireReleaseFlags(inventoryRelease) +
            " ORDER BY b.denomination",
        )
        .bind(campaignId, args[1], characterId, ...args, ...inventoryRelease)
        .all<{ denomination: Reward["denomination"]; balance: number | null }>();
      if (!result.results.length) return null;
      return {
        coins: result.results.flatMap((row) =>
          row.denomination !== null && row.balance !== null
            ? [{ denomination: row.denomination, balance: row.balance }]
            : [],
        ),
      };
    },

    async grantExperience(token: string, campaignId: string, raw: unknown, now: Date) {
      const input = grantCampaignExperienceSchema.safeParse(raw);
      const args = await sessionArgs(token, now);
      if (!input.success || !args) return { state: "missing" } as const;
      const { operationId, characterId, amount } = input.data;
      const at = args[1];
      const db = primary();
      // One guarded event INSERT triggers the matching sheet write. Unique
      // operation IDs and per-campaign sequencing work across Worker instances.
      const [written, receipt] = await db.batch<Reward>([
        db
          .prepare(
            "INSERT INTO campaign_gameplay_events(campaign_id,operation_id,sequence,kind,actor_id,character_id,amount,resulting_experience,resulting_sheet_revision,recorded_at)" +
              " SELECT c.id,?,(SELECT coalesce(max(prev.sequence),0)+1 FROM campaign_gameplay_events prev WHERE prev.campaign_id=c.id)," +
              " 'grant-experience',s.user_id,ch.id,?,json_extract(sh.sheet,'$.experience')+?,sh.revision+1,?" +
              authenticated +
              membership +
              " JOIN campaign_rulesets p ON p.campaign_id=c.id" +
              " JOIN characters ch ON ch.campaign_id=c.id AND ch.id=? AND ch.deleted_at IS NULL" +
              " JOIN campaign_members recipient ON recipient.campaign_id=c.id AND recipient.user_id=ch.owner_id AND recipient.joined_at<=?" +
              " JOIN character_sheets sh ON sh.character_id=ch.id" +
              eligible +
              requireReleaseFlags(characterRelease) +
              grantsRewards +
              " AND sh.revision<2147483647 AND json_type(sh.sheet,'$.experience')='integer'" +
              " AND json_extract(sh.sheet,'$.experience') BETWEEN 0 AND 99999999-?" +
              " ON CONFLICT(campaign_id,operation_id) DO NOTHING RETURNING operation_id AS operationId",
          )
          .bind(
            operationId,
            amount,
            amount,
            at,
            campaignId,
            at,
            characterId,
            at,
            ...args,
            ...characterRelease,
            at,
            at,
            at,
            amount,
          ),
        db
          .prepare(
            "SELECT " +
              projection +
              authenticated +
              membership +
              " JOIN campaign_gameplay_events e ON e.campaign_id=c.id AND e.operation_id=? AND e.actor_id=s.user_id" +
              eligible +
              requireReleaseFlags(characterRelease) +
              grantsRewards,
          )
          .bind(campaignId, at, operationId, ...args, ...characterRelease, at, at, at),
      ]);
      const event = receipt?.results[0];
      if (!event) return { state: "missing" } as const;
      if (
        event.kind !== "grant-experience" ||
        event.characterId !== characterId ||
        event.amount !== amount
      )
        return { state: "conflict" } as const;
      return {
        state: written?.results.length === 1 ? "granted" : "already-granted",
        event,
      } as const;
    },

    async rewardTargets(token: string, campaignId: string, after: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const at = args[1];
      const rows = await primary()
        .prepare(
          "SELECT ch.id,ch.name" +
            authenticated +
            membership +
            " JOIN campaign_rulesets p ON p.campaign_id=c.id" +
            " LEFT JOIN (characters ch JOIN character_sheets sh ON sh.character_id=ch.id" +
            " JOIN campaign_members recipient ON recipient.campaign_id=ch.campaign_id AND recipient.user_id=ch.owner_id)" +
            " ON ch.campaign_id=c.id AND ch.deleted_at IS NULL AND ch.id>? AND recipient.joined_at<=?" +
            eligible +
            requireReleaseFlags(characterRelease) +
            grantsRewards +
            " ORDER BY ch.id LIMIT 51",
        )
        .bind(campaignId, at, after, at, ...args, ...characterRelease, at, at, at)
        .all<{ id: string | null; name: string | null }>();
      if (!rows.results.length) return null;
      const items = rows.results
        .filter((row): row is { id: string; name: string } => row.id !== null && row.name !== null)
        .slice(0, 50);
      return { items, next: rows.results.length > 50 ? (items.at(-1)?.id ?? null) : null };
    },

    async journal(
      token: string,
      campaignId: string,
      cursor: number,
      now: Date,
      direction: "after" | "before" = "after",
    ) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      // The left join retains an empty authorized result without leaking a
      // different campaign or other players' rewards into a player's journal.
      const page = await primary()
        .prepare(
          activeTimeline +
            "SELECT " +
            projection +
            ",named.name AS recipientName,asset.name AS itemName" +
            ",(EXISTS(SELECT 1 FROM live_ranges WHERE e.sequence>lower AND e.sequence<=upper) AND NOT EXISTS (SELECT 1 FROM gameplay_deletion_tombstones t WHERE t.kind='character' AND t.entity_id=e.character_id)) AS active" +
            authenticated +
            membership +
            " LEFT JOIN campaign_gameplay_events e ON e.campaign_id=c.id AND e.sequence" +
            (direction === "before" ? "<?" : ">?") +
            " AND (e.kind='grant-experience' OR (SELECT enabled FROM feature_flag_changes WHERE key='inventory' ORDER BY revision DESC LIMIT 1)=1) AND" +
            " (s.user_id=c.owner_id OR e.actor_id=s.user_id OR EXISTS(SELECT 1 FROM characters ch" +
            " WHERE ch.id=e.character_id AND ch.campaign_id=c.id AND ch.owner_id=s.user_id AND ch.deleted_at IS NULL))" +
            " LEFT JOIN characters named ON named.id=e.character_id AND named.campaign_id=c.id AND named.deleted_at IS NULL" +
            " LEFT JOIN items asset ON asset.id=e.item_id" +
            eligible +
            requireReleaseFlags(characterRelease) +
            " ORDER BY e.sequence " +
            (direction === "before" ? "DESC" : "ASC") +
            " LIMIT 51",
        )
        .bind(campaignId, campaignId, args[1], cursor, ...args, ...characterRelease)
        .all<
          | (Reward & { active: number; recipientName: string | null; itemName: string | null })
          | { operationId: null }
        >();
      if (!page.results.length) return null;
      const items = page.results.filter(
        (
          item,
        ): item is Reward & {
          active: number;
          recipientName: string | null;
          itemName: string | null;
        } => item.operationId !== null,
      );
      const events = items
        .slice(0, 50)
        .map(({ active, ...event }) => ({ ...event, onCurrentTimeline: active === 1 }));
      return { events, next: items.length > 50 ? (events.at(-1)?.sequence ?? null) : null };
    },
  };
}
