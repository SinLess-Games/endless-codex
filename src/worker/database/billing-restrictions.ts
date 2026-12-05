import { authenticated, eligible, idPattern, sessionArgs } from "@/worker/database/authorization";
import { requireReleaseFlags } from "@/worker/database/authorization-release";
import { z } from "zod";

const commandSchema = z.strictObject({
  userId: z.string().regex(idPattern),
  restricted: z.boolean(),
  reason: z.string().trim().min(1).max(500),
});

// Internal staff operation; the HTTP route and native support are not exposed.
// Finance currently denotes the approved CFO capability. Require a fresh
// post-assignment MFA web session and check authorization in the write itself.
export async function changeBillingRestriction(
  db: D1Database,
  token: string,
  input: unknown,
  now: Date,
) {
  const parsed = commandSchema.safeParse(input);
  const args = await sessionArgs(token, now);
  if (!parsed.success || !args) return null;
  const { userId, restricted, reason } = parsed.data;
  const id = crypto.randomUUID();
  const at = args[1];
  const result = await db
    .withSession("first-primary")
    .prepare(
      "INSERT INTO billing_restriction_audit(id,user_id,actor_id,restricted,reason,created_at)" +
        " SELECT ?,w.user_id,s.user_id,?,?,?" +
        authenticated +
        " JOIN staff_role_assignments a ON a.user_id=s.user_id AND a.role IN ('owner','finance') AND a.revoked_at IS NULL AND a.granted_at<s.created_at" +
        " JOIN billing_wallets w ON w.user_id=? AND w.user_id<>s.user_id AND w.restricted<>?" +
        eligible +
        " AND f.factor_id=s.mfa_verified_factor_id AND s.created_at>?" +
        requireReleaseFlags(["adminConsole", "adminBilling"]) +
        " RETURNING id",
    )
    .bind(
      id,
      Number(restricted),
      reason,
      at,
      userId,
      Number(restricted),
      ...args,
      at - 300000,
      "adminConsole",
      "adminBilling",
    )
    .all<{ id: string }>();
  return result.results[0] ?? null;
}
