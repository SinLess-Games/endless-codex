import { authenticated, eligible, sessionArgs, idPattern } from "@/worker/database/authorization";
import { requireReleaseFlags } from "@/worker/database/authorization-release";
import { z } from "zod";

const requestSchema = z.strictObject({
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
const reviewSchema = z.strictObject({
  id: z.string().regex(idPattern),
  decision: z.enum(["approved", "rejected"]),
});

const staffAuth = `SELECT s.user_id ${authenticated}
  JOIN staff_role_assignments a ON a.user_id=s.user_id
    AND a.role IN ('owner','finance') AND a.revoked_at IS NULL
    AND a.granted_at<s.created_at
  ${eligible} AND f.factor_id=s.mfa_verified_factor_id
  AND s.created_at>? ${requireReleaseFlags(["adminConsole", "adminBilling"])}
  LIMIT 1`;

const authBindings = (args: readonly [string, number, number, number]) => [
  ...args,
  args[1] - 300000,
  "adminConsole",
  "adminBilling",
];

/** Submits a pending adjustment; never changes wallet balances. */
export async function submitBillingAdjustmentRequest(
  db: D1Database,
  token: string,
  input: unknown,
  now: Date,
) {
  const parsed = requestSchema.safeParse(input);
  const args = await sessionArgs(token, now);
  if (!parsed.success || !args) return null;
  const { id, userId, currency, amount, reason } = parsed.data;
  const at = args[1];
  const result = await db
    .withSession("first-primary")
    .prepare(
      `WITH staff AS (${staffAuth})
     INSERT INTO billing_adjustment_requests
       (id,user_id,requester_id,currency,amount,reason,created_at,expires_at)
     SELECT ?,w.user_id,staff.user_id,?,?,?,?,?
     FROM staff JOIN billing_wallets w ON w.user_id=?
     WHERE staff.user_id<>w.user_id AND w.restricted=0
     RETURNING id`,
    )
    .bind(...authBindings(args), id, currency, amount, reason, at, at + 86400000, userId)
    .all<{ id: string }>();
  return result.results[0] ?? null;
}

/** Reviewer authenticates in their own session. The approval trigger atomically
 * creates the immutable adjustment and changes the wallet, or rolls back. */
export async function reviewBillingAdjustmentRequest(
  db: D1Database,
  token: string,
  input: unknown,
  now: Date,
) {
  const parsed = reviewSchema.safeParse(input);
  const args = await sessionArgs(token, now);
  if (!parsed.success || !args) return null;
  const result = await db
    .withSession("first-primary")
    .prepare(
      `WITH reviewer AS (${staffAuth})
     UPDATE billing_adjustment_requests SET
       status=?, reviewer_id=(SELECT user_id FROM reviewer), reviewed_at=?
     WHERE id=? AND status='pending' AND expires_at>?
       AND requester_id<>(SELECT user_id FROM reviewer)
       AND user_id<>(SELECT user_id FROM reviewer)
       AND EXISTS(SELECT 1 FROM reviewer)
       AND EXISTS(
         SELECT 1 FROM staff_role_assignments requester_role
         WHERE requester_role.user_id=billing_adjustment_requests.requester_id
           AND requester_role.role IN ('owner','finance')
           AND requester_role.revoked_at IS NULL
           AND requester_role.granted_at<=billing_adjustment_requests.created_at
       )
     RETURNING id,status`,
    )
    .bind(...authBindings(args), parsed.data.decision, args[1], parsed.data.id, args[1])
    .all<{ id: string; status: string }>();
  return result.results[0] ?? null;
}
