import { requireReleaseFlags } from "@/worker/database/authorization-release";
import type { FeatureFlagKey } from "@/shared/schemas/feature-flags";
import { authenticated, eligible, idPattern, sessionArgs } from "@/worker/database/authorization";
import { campaignDelegations } from "@/worker/lib/authorization/policy";
import { z } from "zod";

const id = z.string().regex(idPattern);
const permissions = z.array(z.enum(campaignDelegations)).max(campaignDelegations.length);
export const campaignAuthorizationCommand = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("set-assistant"), target: id, permissions }),
  z.strictObject({ kind: z.literal("remove-assistant"), target: id }),
  z.strictObject({
    kind: z.literal("save-role"),
    role: id,
    name: z.string().trim().min(1).max(64),
    permissions,
  }),
  z.strictObject({ kind: z.literal("delete-role"), role: id }),
  z.strictObject({ kind: z.literal("set-custom"), target: id, role: id }),
  z.strictObject({ kind: z.literal("remove-custom"), target: id }),
  z.strictObject({ kind: z.literal("offer-transfer"), target: id, confirm: z.literal(true) }),
  z.strictObject({ kind: z.literal("cancel-transfer"), offer: id }),
  z.strictObject({ kind: z.literal("accept-transfer"), offer: id, confirm: z.literal(true) }),
]);

const recentMfa = " AND f.factor_id = s.mfa_verified_factor_id AND s.created_at > ? ";
const fiveMinutes = 5 * 60_000;
type Value = string | number | null;

/** Each action authorizes and writes inside one D1 batch. The unique audit ID
 * gates every change; a denied request writes neither state nor audit. A SQL
 * failure rolls back both. Do not reuse a prior authorization decision. */
export function createCampaignAuthorizationActions(binding: D1Database) {
  return {
    async execute(
      token: string,
      campaign: string,
      input: unknown,
      now: Date,
      flags: readonly FeatureFlagKey[] = [],
    ) {
      const parsed = campaignAuthorizationCommand.safeParse(input);
      if (!parsed.success || !idPattern.test(campaign)) return null;
      const command = parsed.data;
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const at = args[1];
      const op = crypto.randomUUID();
      const subject = "target" in command ? command.target : null;
      const session = binding.withSession("first-primary");
      const sql = (statement: string, ...values: Value[]) =>
        session.prepare(statement).bind(...values);
      const guard = "EXISTS (SELECT 1 FROM campaign_authorization_audit WHERE id = ?)";
      const targetMember =
        " AND ? <> c.owner_id AND EXISTS (SELECT 1 FROM campaign_members tm WHERE tm.campaign_id = c.id AND tm.user_id = ? AND tm.joined_at <= ?)";
      const offerExists =
        "EXISTS (SELECT 1 FROM campaign_ownership_offers o JOIN campaign_members om ON om.campaign_id = o.campaign_id AND om.user_id = o.from_user_id AND om.joined_at <= ? WHERE o.campaign_id = c.id AND o.id = ? AND o.from_user_id = c.owner_id";
      const base =
        " JOIN campaign_members m ON m.user_id = s.user_id AND m.campaign_id = ? AND m.joined_at <= ?" +
        " JOIN campaigns c ON c.id = m.campaign_id AND c.deleted_at IS NULL";
      const mask =
        "permissions" in command
          ? command.permissions.reduce(
              (value, permission) => value | (1 << campaignDelegations.indexOf(permission)),
              0,
            )
          : null;
      let detail: string | null = null;
      let subjectExpr = "?";
      let auditSubject: Value[] = [subject];
      let where = " AND s.user_id = c.owner_id";
      let whereArgs: Value[] = [];
      const statements: D1PreparedStatement[] = [];
      if (subject !== null) {
        where += targetMember;
        whereArgs.push(subject, subject, at);
      }
      switch (command.kind) {
        case "set-assistant":
        case "remove-assistant": {
          if (command.kind === "remove-assistant") {
            where +=
              " AND EXISTS (SELECT 1 FROM campaign_assistant_roles WHERE campaign_id = c.id AND user_id = ?)";
            whereArgs.push(command.target);
          }
          statements.push(
            sql(
              "DELETE FROM campaign_assistant_roles WHERE campaign_id = ? AND user_id = ? AND " +
                guard,
              campaign,
              command.target,
              op,
            ),
          );
          if (command.kind === "set-assistant") {
            detail = JSON.stringify({ permissions: command.permissions });
            statements.push(
              sql(
                "DELETE FROM campaign_custom_assignments WHERE campaign_id = ? AND user_id = ? AND " +
                  guard,
                campaign,
                command.target,
                op,
              ),
              sql(
                "INSERT INTO campaign_assistant_roles (campaign_id,user_id,appointed_at) SELECT ?,?,? WHERE " +
                  guard,
                campaign,
                command.target,
                at,
                op,
              ),
            );
            for (const permission of new Set(command.permissions)) {
              statements.push(
                sql(
                  "INSERT INTO campaign_assistant_grants (campaign_id,user_id,permission,granted_at) SELECT ?,?,?,? WHERE " +
                    guard,
                  campaign,
                  command.target,
                  permission,
                  at,
                  op,
                ),
              );
            }
          }
          break;
        }
        case "save-role":
          detail = JSON.stringify({
            role: command.role,
            name: command.name,
            permissions: command.permissions,
          });
          statements.push(
            sql(
              "INSERT INTO campaign_custom_roles (campaign_id,id,name,permissions) SELECT ?,?,?,? WHERE " +
                guard +
                " ON CONFLICT(campaign_id,id) DO UPDATE SET name = excluded.name, permissions = excluded.permissions",
              campaign,
              command.role,
              command.name,
              mask,
              op,
            ),
          );
          break;
        case "delete-role":
          detail = JSON.stringify({ role: command.role });
          where +=
            " AND EXISTS (SELECT 1 FROM campaign_custom_roles WHERE campaign_id = c.id AND id = ?)";
          whereArgs.push(command.role);
          statements.push(
            sql(
              "DELETE FROM campaign_custom_roles WHERE campaign_id = ? AND id = ? AND " + guard,
              campaign,
              command.role,
              op,
            ),
          );
          break;
        case "set-custom":
          detail = JSON.stringify({ role: command.role });
          where +=
            " AND EXISTS (SELECT 1 FROM campaign_custom_roles WHERE campaign_id = c.id AND id = ?)";
          whereArgs.push(command.role);
          statements.push(
            sql(
              "DELETE FROM campaign_assistant_roles WHERE campaign_id = ? AND user_id = ? AND " +
                guard,
              campaign,
              command.target,
              op,
            ),
            sql(
              "INSERT INTO campaign_custom_assignments (campaign_id,user_id,role_id) SELECT ?,?,? WHERE " +
                guard +
                " ON CONFLICT(campaign_id,user_id) DO UPDATE SET role_id = excluded.role_id",
              campaign,
              command.target,
              command.role,
              op,
            ),
          );
          break;
        case "remove-custom":
          where +=
            " AND EXISTS (SELECT 1 FROM campaign_custom_assignments WHERE campaign_id = c.id AND user_id = ?)";
          whereArgs.push(command.target);
          statements.push(
            sql(
              "DELETE FROM campaign_custom_assignments WHERE campaign_id = ? AND user_id = ? AND " +
                guard,
              campaign,
              command.target,
              op,
            ),
          );
          break;
        case "offer-transfer":
          statements.push(
            sql(
              "INSERT INTO campaign_ownership_offers (campaign_id,id,from_user_id,target_user_id,expires_at) SELECT campaign_id,id,actor_id,subject_id,? FROM campaign_authorization_audit WHERE id = ?" +
                " ON CONFLICT(campaign_id) DO UPDATE SET id=excluded.id,from_user_id=excluded.from_user_id,target_user_id=excluded.target_user_id,expires_at=excluded.expires_at",
              at + fiveMinutes,
              op,
            ),
          );
          break;
        case "cancel-transfer":
          detail = JSON.stringify({ offer: command.offer });
          where += " AND " + offerExists + ")";
          whereArgs.push(at, command.offer);
          statements.push(
            sql(
              "DELETE FROM campaign_ownership_offers WHERE campaign_id = ? AND id = ? AND " + guard,
              campaign,
              command.offer,
              op,
            ),
          );
          break;
        case "accept-transfer":
          detail = JSON.stringify({ offer: command.offer });
          subjectExpr = "c.owner_id";
          auditSubject = [];
          where =
            " AND s.user_id <> c.owner_id AND " +
            offerExists +
            " AND o.target_user_id = s.user_id AND o.expires_at > ?)";
          whereArgs = [at, command.offer, at];
          for (const table of ["campaign_assistant_roles", "campaign_custom_assignments"]) {
            statements.push(
              sql(
                "DELETE FROM " +
                  table +
                  " WHERE campaign_id = ? AND user_id IN (SELECT actor_id FROM campaign_authorization_audit WHERE id = ? UNION SELECT subject_id FROM campaign_authorization_audit WHERE id = ?)",
                campaign,
                op,
                op,
              ),
            );
          }
          statements.push(
            sql(
              "UPDATE campaigns SET owner_id = (SELECT actor_id FROM campaign_authorization_audit WHERE id = ?), updated_at = ? WHERE id = ? AND " +
                guard,
              op,
              at,
              campaign,
              op,
            ),
            sql(
              "DELETE FROM campaign_ownership_offers WHERE campaign_id = ? AND id = ? AND " + guard,
              campaign,
              command.offer,
              op,
            ),
          );
          break;
      }
      const [audit] = await session.batch([
        sql(
          "INSERT INTO campaign_authorization_audit (id,campaign_id,actor_id,subject_id,kind,detail,recorded_at) " +
            "SELECT ?,c.id,s.user_id," +
            subjectExpr +
            ",?,?,?" +
            authenticated +
            base +
            eligible +
            recentMfa +
            where +
            requireReleaseFlags(flags),
          op,
          ...auditSubject,
          command.kind,
          detail,
          at,
          campaign,
          at,
          ...args,
          at - fiveMinutes,
          ...whereArgs,
          ...flags,
        ),
        ...statements,
      ]);
      return audit.meta.changes === 1 ? { id: op } : null;
    },
    async pendingOffer(
      token: string,
      campaign: string,
      now: Date,
      flags: readonly FeatureFlagKey[] = [],
    ) {
      const args = await sessionArgs(token, now);
      if (!args || !idPattern.test(campaign)) return null;
      return binding
        .withSession("first-primary")
        .prepare(
          "SELECT o.id, o.from_user_id AS fromUserId, o.target_user_id AS targetUserId, o.expires_at AS expiresAt" +
            authenticated +
            " JOIN campaign_members m ON m.user_id = s.user_id AND m.campaign_id = ? AND m.joined_at <= ?" +
            " JOIN campaigns c ON c.id = m.campaign_id AND c.deleted_at IS NULL" +
            " JOIN campaign_ownership_offers o ON o.campaign_id = c.id AND o.from_user_id = c.owner_id AND o.expires_at > ?" +
            eligible +
            " AND s.user_id IN (o.from_user_id, o.target_user_id)" +
            requireReleaseFlags(flags),
        )
        .bind(campaign, args[1], args[1], ...args, ...flags)
        .first();
    },
    async ownHistory(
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
          "SELECT a.id, a.kind, a.recorded_at AS recordedAt" +
            authenticated +
            " JOIN campaign_members m ON m.user_id = s.user_id AND m.campaign_id = ? AND m.joined_at <= ?" +
            " JOIN campaigns c ON c.id = m.campaign_id AND c.deleted_at IS NULL" +
            " JOIN campaign_authorization_audit a ON a.campaign_id = c.id AND (a.actor_id = s.user_id OR a.subject_id = s.user_id)" +
            eligible +
            requireReleaseFlags(flags) +
            " AND (a.legal_hold=1 OR a.recorded_at>?) ORDER BY a.recorded_at DESC, a.id DESC LIMIT 50",
        )
        .bind(campaign, args[1], ...args, ...flags, now.getTime() - 90 * 86400000)
        .all<{ id: string; kind: string; recordedAt: number }>();
      return results;
    },
  };
}
