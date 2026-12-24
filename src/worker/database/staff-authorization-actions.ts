import { requireReleaseFlags } from "@/worker/database/authorization-release";
import type { FeatureFlagKey } from "@/shared/schemas/feature-flags";
import { authenticated, eligible, idPattern, sessionArgs } from "@/worker/database/authorization";
import { z } from "zod";

const staffRoles = ["administrator", "developer", "finance", "moderator", "support"] as const;
const target = z.string().regex(idPattern);
export const staffAuthorizationCommand = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("assign"),
    target,
    role: z.enum(staffRoles),
    confirm: z.literal(true),
  }),
  z.strictObject({ kind: z.literal("revoke"), target, confirm: z.literal(true) }),
]);

/** One approved fixed role per account. No owner provisioning, delegation,
 * owner transfer, or multiple-role composition through this interface. */
export function createStaffAuthorizationActions(binding: D1Database) {
  return {
    async listTargets(
      token: string,
      now: Date,
      after: string = "",
      flags: readonly FeatureFlagKey[] = [],
    ) {
      const args = await sessionArgs(token, now);
      if (!args) return null;
      const db = binding.withSession("first-primary");
      const { results } = await db
        .prepare(
          "SELECT u.id, u.display_name AS name, i2.email, coalesce(prior.role,'player') AS role, CASE WHEN f2.confirmed_at IS NOT NULL THEN 1 ELSE 0 END AS mfaReady" +
            authenticated +
            " JOIN staff_role_assignments a ON a.user_id=s.user_id AND a.role='owner' AND a.revoked_at IS NULL AND a.granted_at<s.created_at" +
            " LEFT JOIN users u ON u.id>? AND u.id<>s.user_id AND EXISTS(SELECT 1 FROM auth_identities verified WHERE verified.user_id=u.id AND verified.email_verified_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM staff_role_assignments o WHERE o.user_id=u.id AND o.role='owner')" +
            " LEFT JOIN auth_identities i2 ON i2.user_id=u.id AND i2.email_verified_at IS NOT NULL" +
            " LEFT JOIN auth_totp_factors f2 ON f2.user_id=u.id AND f2.confirmed_at IS NOT NULL" +
            " LEFT JOIN staff_role_assignments prior ON prior.user_id=u.id AND prior.revoked_at IS NULL" +
            eligible +
            " AND f.factor_id=s.mfa_verified_factor_id" +
            requireReleaseFlags(flags) +
            " ORDER BY u.id LIMIT 51",
        )
        .bind(after, ...args, ...flags)
        .all<{
          id: string | null;
          name: string | null;
          email: string | null;
          role: string;
          mfaReady: number;
        }>();
      if (!results.length) return null;
      const items = results.filter((row) => row.id !== null && row.email !== null).slice(0, 50);
      return { items, next: results.length > 50 ? (results[49]?.id ?? null) : null };
    },
    async execute(token: string, input: unknown, now: Date, flags: readonly FeatureFlagKey[] = []) {
      const parsed = staffAuthorizationCommand.safeParse(input);
      const args = await sessionArgs(token, now);
      if (!parsed.success || !args) return null;
      const command = parsed.data;
      const next = command.kind === "assign" ? command.role : null;
      const at = args[1];
      const op = crypto.randomUUID();
      const session = binding.withSession("first-primary");
      const [audit] = await session.batch([
        session
          .prepare(
            "INSERT INTO staff_authorization_audit (id,actor_id,subject_id,previous_role,next_role,recorded_at)" +
              " SELECT ?, s.user_id, u.id, prior.role, ?, ?" +
              authenticated +
              " JOIN staff_role_assignments a ON a.user_id = s.user_id AND a.role = 'owner' AND a.revoked_at IS NULL AND a.granted_at < s.created_at" +
              " JOIN users u ON u.id = ? AND u.id <> s.user_id" +
              " LEFT JOIN staff_role_assignments prior ON prior.user_id = u.id AND prior.revoked_at IS NULL" +
              eligible +
              " AND f.factor_id = s.mfa_verified_factor_id AND s.created_at > ?" +
              " AND prior.role IS NOT ? AND NOT EXISTS (SELECT 1 FROM staff_role_assignments owner_role WHERE owner_role.user_id = u.id AND owner_role.role = 'owner')" +
              (next === null
                ? ""
                : " AND EXISTS (SELECT 1 FROM auth_identities i2 JOIN auth_totp_factors f2 ON f2.user_id = i2.user_id WHERE i2.user_id = u.id AND i2.email_verified_at <= ? AND f2.confirmed_at <= ?)") +
              requireReleaseFlags(flags),
          )
          .bind(
            op,
            next,
            at,
            command.target,
            ...args,
            at - 5 * 60_000,
            next,
            ...(next === null ? [] : [at, at]),
            ...flags,
          ),
        next === null
          ? session
              .prepare(
                "UPDATE staff_role_assignments SET revoked_at = max(granted_at, ?) WHERE user_id = (SELECT subject_id FROM staff_authorization_audit WHERE id = ?)",
              )
              .bind(at, op)
          : session
              .prepare(
                "INSERT INTO staff_role_assignments (user_id, role, granted_at, revoked_at)" +
                  " SELECT subject_id, next_role, recorded_at, NULL FROM staff_authorization_audit WHERE id = ?" +
                  " ON CONFLICT(user_id) DO UPDATE SET role = excluded.role, granted_at = excluded.granted_at, revoked_at = NULL",
              )
              .bind(op),
      ]);
      return audit.meta.changes === 1 ? { id: op } : null;
    },
  };
}
