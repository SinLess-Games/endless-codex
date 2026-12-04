import { webSessionMfaScope } from "@/worker/database/auth-session-policy";
import { createOpaqueAuthToken, hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";

export const deletionRecoveryMs = 2_592_000_000;
// A former member or retained history can make a campaign shared even if
// the owner is its only remaining member.
export const sharedDeletionCampaign = `(
  EXISTS(SELECT 1 FROM campaign_members m WHERE m.campaign_id=c.id AND m.user_id<>c.owner_id)
  OR EXISTS(SELECT 1 FROM characters ch WHERE ch.campaign_id=c.id AND ch.owner_id<>c.owner_id)
  OR EXISTS(SELECT 1 FROM campaign_membership_events e WHERE e.campaign_id=c.id AND (e.actor_id<>c.owner_id OR e.subject_id<>c.owner_id))
  OR EXISTS(SELECT 1 FROM campaign_authorization_audit a WHERE a.campaign_id=c.id AND
    (a.actor_id<>c.owner_id OR (a.subject_id IS NOT NULL AND a.subject_id<>c.owner_id)))
  OR EXISTS(SELECT 1 FROM campaign_gameplay_events g WHERE g.campaign_id=c.id AND g.actor_id<>c.owner_id)
  OR EXISTS(SELECT 1 FROM campaign_disputes d WHERE d.campaign_id=c.id AND
    (d.reporter_id<>c.owner_id OR (d.resolved_by IS NOT NULL AND d.resolved_by<>c.owner_id)))
)`;
const eligibleCampaigns = `SELECT count(*) AS total FROM campaigns c WHERE c.owner_id=? AND ${sharedDeletionCampaign}`;
const role =
  "SELECT count(*) AS total FROM staff_role_assignments WHERE user_id=? AND revoked_at IS NULL";

export function createAccountDeletionStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");
  return {
    async blockers(userId: string) {
      const db = primary();
      const [shared, staff] = await Promise.all([
        db.prepare(eligibleCampaigns).bind(userId).first<number>("total"),
        db.prepare(role).bind(userId).first<number>("total"),
      ]);
      return { sharedCampaigns: shared ?? 0, staff: (staff ?? 0) > 0 };
    },
    async schedule(input: {
      sessionToken: string;
      userId: string;
      revision: number | null;
      now: Date;
    }) {
      const at = input.now.getTime();
      const recoveryCode = createOpaqueAuthToken();
      const recoveryHash = await hashOpaqueAuthToken(recoveryCode);
      const sessionHash = await hashOpaqueAuthToken(input.sessionToken);
      const recoverUntil = at + deletionRecoveryMs;
      const result = await primary()
        .prepare(
          `INSERT INTO account_deletion_requests(id,user_id,recovery_hash,requested_at,recover_until)
        SELECT ?,s.user_id,?,?,? FROM auth_web_sessions s JOIN auth_identities i ON i.user_id=s.user_id
        LEFT JOIN auth_password_credentials p ON p.user_id=s.user_id
        WHERE s.token_hash=? AND s.user_id=? AND i.email_verified_at IS NOT NULL AND p.revision IS ?
          AND s.revoked_at IS NULL AND s.created_at<=? AND s.expires_at>?
          AND (? IS NOT NULL OR s.created_at>?) AND ${webSessionMfaScope("s")}
          AND (${eligibleCampaigns})=0 AND (${role})=0
          AND NOT EXISTS(SELECT 1 FROM account_deletion_requests d WHERE d.user_id=s.user_id AND d.cancelled_at IS NULL)
        RETURNING id`,
        )
        .bind(
          crypto.randomUUID(),
          recoveryHash,
          at,
          recoverUntil,
          sessionHash,
          input.userId,
          input.revision,
          at,
          at,
          input.revision,
          at - 300000,
          input.userId,
          input.userId,
        )
        .first<string>("id");
      return result ? { recoveryCode, recoverUntil: new Date(recoverUntil) } : null;
    },
    async cancel(email: string, recoveryCode: string, now: Date) {
      const at = now.getTime();
      const digest = await hashOpaqueAuthToken(recoveryCode);
      const row = await primary()
        .prepare(
          `UPDATE account_deletion_requests SET cancelled_at=?
          WHERE recovery_hash=? AND requested_at<=? AND recover_until>? AND cancelled_at IS NULL
          AND user_id=(SELECT user_id FROM auth_identities WHERE email=? AND email_verified_at IS NOT NULL)
          RETURNING id`,
        )
        .bind(at, digest, at, at, email)
        .first<string>("id");
      return row !== null;
    },
  };
}
