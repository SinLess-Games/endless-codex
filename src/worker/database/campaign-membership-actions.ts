import { requireReleaseFlags } from "@/worker/database/authorization-release";
import type { FeatureFlagKey } from "@/shared/schemas/feature-flags";
import { authenticated, eligible, idPattern, sessionArgs } from "@/worker/database/authorization";
import { campaignAuthorityClause } from "@/worker/database/campaign-authority-clause";
import { z } from "zod";

const id = z.string().regex(idPattern);
const note = z.string().trim().min(1).max(500);
export const campaignMembershipCommand = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("invite"), target: id }),
  z.strictObject({ kind: z.literal("accept-invite"), invitation: id, confirm: z.literal(true) }),
  z.strictObject({ kind: z.literal("remove-member"), target: id, confirm: z.literal(true) }),
  z.strictObject({ kind: z.literal("open-dispute"), summary: note }),
  z.strictObject({ kind: z.literal("resolve-dispute"), dispute: id, resolution: note }),
]);

const member = (user: string) =>
  `EXISTS (SELECT 1 FROM campaign_members cm WHERE cm.campaign_id = c.id AND cm.user_id = ${user} AND cm.joined_at <= ?)`;

const fiveMinutes = 300_000;
const oneDay = 86_400_000;
type Value = string | number;

export function createCampaignMembershipActions(binding: D1Database) {
  return {
    async execute(
      token: string,
      campaign: string,
      input: unknown,
      now: Date,
      flags: readonly FeatureFlagKey[] = [],
    ) {
      const parsed = campaignMembershipCommand.safeParse(input);
      const args = await sessionArgs(token, now);
      if (!parsed.success || !args || !idPattern.test(campaign)) return null;
      const command = parsed.data;
      const at = args[1];
      const op = crypto.randomUUID();
      const db = binding.withSession("first-primary");
      const sql = (statement: string, ...values: Value[]) => db.prepare(statement).bind(...values);
      const guard = "EXISTS (SELECT 1 FROM campaign_membership_events WHERE id = ?)";
      let scope = " JOIN campaigns c ON c.id = ? AND c.deleted_at IS NULL";
      const scopeArgs: Value[] = [campaign];
      let filter = " AND " + member("s.user_id");
      let filterArgs: Value[] = [at];
      let subject = "s.user_id";
      let subjectArgs: Value[] = [];
      let mutation: D1PreparedStatement;
      const freshMfa = " AND f.factor_id = s.mfa_verified_factor_id AND s.created_at > ?";
      switch (command.kind) {
        case "invite":
          scope += " JOIN auth_identities u ON u.user_id = ? AND u.email_verified_at <= ?";
          subject = "u.user_id";
          scopeArgs.push(command.target, at);
          filter +=
            " AND u.user_id <> s.user_id AND u.user_id <> c.owner_id AND NOT " +
            member("u.user_id") +
            freshMfa +
            " AND " +
            campaignAuthorityClause("s.user_id", "invite-members") +
            " AND NOT EXISTS (SELECT 1 FROM campaign_invitations WHERE campaign_id = c.id AND target_id = u.user_id AND expires_at > ?)";
          filterArgs.push(at, at - fiveMinutes, at, at, at, at);
          mutation = sql(
            "INSERT INTO campaign_invitations (campaign_id,target_id,inviter_id,id,expires_at)" +
              " SELECT campaign_id,subject_id,actor_id,id,? FROM campaign_membership_events WHERE id = ?" +
              " ON CONFLICT(campaign_id,target_id) DO UPDATE SET inviter_id=excluded.inviter_id,id=excluded.id,expires_at=excluded.expires_at",
            at + oneDay,
            op,
          );
          break;
        case "accept-invite":
          scope +=
            " JOIN campaign_invitations inv ON inv.campaign_id = c.id AND inv.id = ? AND inv.target_id = s.user_id AND inv.expires_at > ?";
          scopeArgs.push(command.invitation, at);
          filter =
            " AND NOT " +
            member("s.user_id") +
            " AND " +
            member("inv.inviter_id") +
            " AND " +
            campaignAuthorityClause("inv.inviter_id", "invite-members");
          filterArgs = [at, at, at, at, at];
          mutation = sql(
            "INSERT INTO campaign_members (campaign_id,user_id,joined_at) SELECT campaign_id,subject_id,recorded_at FROM campaign_membership_events WHERE id = ?",
            op,
          );
          break;
        case "remove-member":
          subject = "?";
          subjectArgs = [command.target];
          filter +=
            " AND ? <> c.owner_id AND ? <> s.user_id AND " +
            member("?") +
            freshMfa +
            " AND " +
            campaignAuthorityClause("s.user_id", "remove-members") +
            " AND (s.user_id = c.owner_id OR (NOT EXISTS (SELECT 1 FROM campaign_assistant_roles WHERE campaign_id=c.id AND user_id=?) AND NOT EXISTS (SELECT 1 FROM campaign_custom_assignments WHERE campaign_id=c.id AND user_id=?)))";
          filterArgs.push(
            command.target,
            command.target,
            command.target,
            at,
            at - fiveMinutes,
            at,
            at,
            at,
            command.target,
            command.target,
          );
          mutation = sql(
            "DELETE FROM campaign_members WHERE campaign_id = ? AND user_id = ? AND " + guard,
            campaign,
            command.target,
            op,
          );
          break;
        case "open-dispute":
          mutation = sql(
            "INSERT INTO campaign_disputes (id,campaign_id,reporter_id,summary,opened_at) SELECT id,campaign_id,actor_id,?,recorded_at FROM campaign_membership_events WHERE id = ?",
            command.summary,
            op,
          );
          break;
        case "resolve-dispute":
          scope +=
            " JOIN campaign_disputes d ON d.campaign_id=c.id AND d.id=? AND d.resolved_at IS NULL";
          scopeArgs.push(command.dispute);
          subject = "d.reporter_id";
          filter += " AND c.owner_id = s.user_id" + freshMfa;
          filterArgs.push(at - fiveMinutes);
          mutation = sql(
            "UPDATE campaign_disputes SET resolution=?,resolved_by=(SELECT actor_id FROM campaign_membership_events WHERE id=?),resolved_at=? WHERE campaign_id=? AND id=? AND " +
              guard,
            command.resolution,
            op,
            at,
            campaign,
            command.dispute,
            op,
          );
          break;
      }
      const [audit] = await db.batch([
        sql(
          "INSERT INTO campaign_membership_events (id,campaign_id,actor_id,subject_id,kind,recorded_at)" +
            " SELECT ?,c.id,s.user_id," +
            subject +
            ",?,?" +
            authenticated +
            scope +
            eligible +
            filter +
            requireReleaseFlags(flags),
          op,
          ...subjectArgs,
          command.kind,
          at,
          ...scopeArgs,
          ...args,
          ...filterArgs,
          ...flags,
        ),
        mutation,
        ...(command.kind === "accept-invite"
          ? [
              sql(
                "DELETE FROM campaign_invitations WHERE campaign_id = ? AND id = ? AND " + guard,
                campaign,
                command.invitation,
                op,
              ),
            ]
          : []),
      ]);
      return audit.meta.changes === 1 ? { id: op } : null;
    },

    async hasSession(token: string, now: Date) {
      const args = await sessionArgs(token, now);
      if (!args) return false;
      return !!(await binding
        .withSession("first-primary")
        .prepare("SELECT s.id" + authenticated + eligible)
        .bind(...args)
        .first("id"));
    },
    async inbox(token: string, now: Date, flags: readonly FeatureFlagKey[] = []) {
      const args = await sessionArgs(token, now);
      if (!args) return [];
      const { results } = await binding
        .withSession("first-primary")
        .prepare(
          "SELECT e.kind, e.campaign_id AS campaignId, e.recorded_at AS recordedAt, inv.id AS invitationId" +
            authenticated +
            " JOIN campaign_membership_events e ON e.subject_id = s.user_id" +
            " LEFT JOIN campaign_invitations inv ON inv.id=e.id AND inv.expires_at > ?" +
            eligible +
            " AND (e.kind IN ('remove-member','accept-invite','resolve-dispute') OR (e.kind='invite' AND inv.id IS NOT NULL))" +
            requireReleaseFlags(flags) +
            " AND (e.legal_hold=1 OR e.recorded_at>?) ORDER BY e.recorded_at DESC,e.id DESC LIMIT 50",
        )
        .bind(args[1], ...args, ...flags, now.getTime() - 90 * 86400000)
        .all();
      return results;
    },

    async disputes(
      token: string,
      campaign: string,
      now: Date,
      flags: readonly FeatureFlagKey[] = [],
    ) {
      const args = await sessionArgs(token, now);
      if (!args || !idPattern.test(campaign)) return [];
      const { results } = await binding
        .withSession("first-primary")
        .prepare(
          "SELECT d.id, d.summary, d.resolution, d.opened_at AS openedAt, d.resolved_at AS resolvedAt" +
            authenticated +
            " JOIN campaigns c ON c.id = ? AND c.deleted_at IS NULL" +
            " JOIN campaign_disputes d ON d.campaign_id = c.id AND (c.owner_id = s.user_id OR d.reporter_id = s.user_id)" +
            eligible +
            " AND " +
            member("s.user_id") +
            requireReleaseFlags(flags) +
            " AND (d.legal_hold=1 OR d.resolved_at IS NULL OR d.resolved_at>?) ORDER BY d.opened_at DESC,d.id DESC LIMIT 50",
        )
        .bind(campaign, ...args, args[1], ...flags, now.getTime() - 90 * 86400000)
        .all();
      return results;
    },
  };
}
