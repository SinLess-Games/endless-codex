import { authenticated, eligible, idPattern, sessionArgs } from "@/worker/database/authorization";
import { requireReleaseFlags } from "@/worker/database/authorization-release";
import { z } from "zod";

const adjustmentSchema = z.strictObject({
  id: z.string().regex(idPattern),
  userId: z.string().regex(idPattern),
  currency: z.enum(["aiCredits", "astralShards"]),
  amount: z
    .number()
    .int()
    .safe()
    .refine((n) => n !== 0),
  reason: z.string().trim().min(1).max(500),
});

// Internal only. Both administrators must authenticate independently with
// recent MFA; the DB trigger applies the balance and cumulative caps atomically.
// No HTTP route is exposed. The caller supplies a unique idempotency key.
export async function applyBillingAdjustment(
  db: D1Database,
  actorToken: string,
  approverToken: string | null,
  input: unknown,
  now: Date,
) {
  const parsed = adjustmentSchema.safeParse(input);
  const actor = await sessionArgs(actorToken, now);
  const approver = approverToken ? await sessionArgs(approverToken, now) : null;
  if (!parsed.success || !actor || (approverToken && !approver)) return null;
  const { id, userId, currency, amount, reason } = parsed.data;
  const at = actor[1];
  const actorAuth = `SELECT s.user_id ${authenticated}
    JOIN staff_role_assignments a ON a.user_id=s.user_id AND a.role IN ('owner','finance')
      AND a.revoked_at IS NULL AND a.granted_at<s.created_at
    ${eligible} AND f.factor_id=s.mfa_verified_factor_id AND s.created_at>?
    ${requireReleaseFlags(["adminConsole", "adminBilling"])} LIMIT 1`;
  const approverAuth = approver
    ? `SELECT s.user_id ${authenticated}
       JOIN staff_role_assignments a ON a.user_id=s.user_id AND a.role IN ('owner','finance')
         AND a.revoked_at IS NULL AND a.granted_at<s.created_at
       ${eligible} AND f.factor_id=s.mfa_verified_factor_id AND s.created_at>?
       ${requireReleaseFlags(["adminConsole", "adminBilling"])} LIMIT 1`
    : "SELECT NULL AS user_id";
  const statement = `WITH initiator AS (${actorAuth}), second AS (${approverAuth})
    INSERT INTO billing_adjustments
    (id,user_id,actor_id,approver_id,currency,amount,reason,status,created_at,applied_at)
    SELECT ?,w.user_id,initiator.user_id,second.user_id,?,?,?,'applied',?,?
    FROM initiator CROSS JOIN second
    JOIN billing_wallets w ON w.user_id=? AND w.user_id<>initiator.user_id
      AND (second.user_id IS NULL OR (second.user_id<>initiator.user_id AND second.user_id<>w.user_id))
    RETURNING id`;
  // SQLite placeholders in nested auth queries precede outer SELECT values.
  const args: (string | number)[] = [
    ...actor,
    at - 300000,
    "adminConsole",
    "adminBilling",
    ...(approver ? [...approver, at - 300000, "adminConsole", "adminBilling"] : []),
    id,
    currency,
    amount,
    reason,
    at,
    at,
    userId,
  ];
  const result = await db
    .withSession("first-primary")
    .prepare(statement)
    .bind(...args)
    .all<{ id: string }>();
  return result.results[0] ?? null;
}
