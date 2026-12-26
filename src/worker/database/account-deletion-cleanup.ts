import { sharedDeletionCampaign } from "@/worker/database/account-deletion";
import {
  privateExportDigest,
  privateExportKey,
  privateExportPrefix,
  privateLoadoutKey,
  privatePictureKey,
  privateProfileDigest,
} from "@/worker/database/account-private-media";

const owned = "SELECT id FROM campaigns WHERE owner_id=?1";
const stillAuthorized = "EXISTS(SELECT 1 FROM account_deletion_media_jobs WHERE id=?2)";

// Explicit dependency order. An unhandled restrictive relation rolls the entire batch back.
const statements = [
  `DELETE FROM character_inventory WHERE character_id IN (SELECT id FROM characters WHERE campaign_id IN (${owned})) AND ${stillAuthorized}`,
  `DELETE FROM characters WHERE campaign_id IN (${owned}) AND ${stillAuthorized}`,
  ...[
    "campaign_authorization_audit",
    "campaign_membership_events",
    "campaign_disputes",
    "campaign_custom_roles",
    "campaign_invitations",
    "campaign_ownership_offers",
    "campaign_members",
  ].map((table) => `DELETE FROM ${table} WHERE campaign_id IN (${owned}) AND ${stillAuthorized}`),
  `DELETE FROM campaigns WHERE owner_id=?1 AND ${stillAuthorized}`,
  // Retained character inventory stays with the campaign. The inert replacement
  // identity has no email, sign-in methods, membership, roles, or sessions.
  `INSERT INTO users(id,display_name,created_at,updated_at)
   SELECT ?3,'Deleted player',0,0 WHERE ${stillAuthorized}
   AND (EXISTS(SELECT 1 FROM characters WHERE owner_id=?1)
   OR EXISTS(SELECT 1 FROM feature_flag_changes WHERE actor_id=?1))`,
  `UPDATE characters SET owner_id=?3,name='Deleted player character' WHERE owner_id=?1 AND ${stillAuthorized}`,
  `UPDATE feature_flag_changes SET actor_id=?3,reason='Removed with deleted account' WHERE actor_id=?1 AND ${stillAuthorized}`,
  `UPDATE campaign_authorization_audit SET actor_id=CASE WHEN actor_id=?1 THEN 'deleted-actor' ELSE actor_id END,
    subject_id=CASE WHEN subject_id=?1 THEN NULL ELSE subject_id END,detail=NULL
    WHERE (actor_id=?1 OR subject_id=?1) AND ${stillAuthorized}`,
  `UPDATE campaign_gameplay_events SET actor_id='deleted-actor' WHERE actor_id=?1 AND ${stillAuthorized}`,
  `UPDATE campaign_membership_events SET actor_id=CASE WHEN actor_id=?1 THEN 'deleted-actor' ELSE actor_id END,
    subject_id=CASE WHEN subject_id=?1 THEN 'deleted-subject' ELSE subject_id END
    WHERE (actor_id=?1 OR subject_id=?1) AND ${stillAuthorized}`,
  `UPDATE campaign_disputes SET
    reporter_id=CASE WHEN reporter_id=?1 THEN 'deleted-actor' ELSE reporter_id END,
    summary=CASE WHEN reporter_id=?1 THEN 'Removed with deleted account' ELSE summary END,
    resolved_by=CASE WHEN resolved_by=?1 THEN 'deleted-actor' ELSE resolved_by END,
    resolution=CASE WHEN resolved_by=?1 OR (reporter_id=?1 AND resolution IS NOT NULL) THEN 'Removed with deleted account' ELSE resolution END
    WHERE (reporter_id=?1 OR resolved_by=?1) AND ${stillAuthorized}`,
  `UPDATE staff_authorization_audit SET actor_id=CASE WHEN actor_id=?1 THEN 'deleted-actor' ELSE actor_id END,
    subject_id=CASE WHEN subject_id=?1 THEN 'deleted-subject' ELSE subject_id END
    WHERE (actor_id=?1 OR subject_id=?1) AND ${stillAuthorized}`,
  `DELETE FROM campaign_members WHERE user_id=?1 AND ${stillAuthorized}`,
  ...[
    "staff_role_assignments",
    "auth_passkey_challenges",
    "auth_passkeys",
    "auth_passkey_handles",
    "auth_connection_intents",
    "auth_connection_events",
    "auth_security_events",
    "auth_email_codes",
    "auth_native_grants",
    "auth_native_session_families",
    "auth_totp_challenges",
    "auth_totp_factors",
    "auth_recovery_codes",
    "auth_action_tokens",
    "auth_registration_acceptances",
    "auth_password_credentials",
    "auth_provider_accounts",
    "auth_web_sessions",
  ].map((table) => `DELETE FROM ${table} WHERE user_id=?1 AND ${stillAuthorized}`),
  `DELETE FROM auth_identities WHERE user_id=?1 AND ${stillAuthorized}`,
  `DELETE FROM users WHERE id=?1 AND ${stillAuthorized}`,
];

interface MediaJob {
  id: string;
  profile_digest: string;
  export_digest: string;
}

// Internal primitive only. Do not schedule or expose a production entry point
// until the retention, backup and processor reconciliation runbook is approved.
export function createAccountDeletionCleanup(binding: D1Database, media: R2Bucket) {
  return {
    async purgeExpiredRequest(requestId: string, now: Date) {
      const db = binding.withSession("first-primary");
      const at = now.getTime();
      if (!Number.isSafeInteger(at)) throw new Error("Invalid account cleanup time");
      const candidate = await db
        .prepare(
          "SELECT user_id FROM account_deletion_requests WHERE id=? AND cancelled_at IS NULL AND recover_until<=?",
        )
        .bind(requestId, at)
        .first<string>("user_id");
      if (!candidate) return false;
      const [profileDigest, exportDigest] = await Promise.all([
        privateProfileDigest(candidate),
        privateExportDigest(candidate),
      ]);
      const jobId = crypto.randomUUID();
      const tombstoneId = "deleted-player-" + crypto.randomUUID();
      const [guard] = await db.batch([
        db
          .prepare(
            `INSERT INTO account_deletion_media_jobs(id,profile_digest,export_digest,created_at)
          SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM account_deletion_requests d
            WHERE d.id=? AND d.user_id=? AND d.cancelled_at IS NULL AND d.recover_until<=?
            AND NOT EXISTS(SELECT 1 FROM staff_role_assignments s WHERE s.user_id=d.user_id AND s.revoked_at IS NULL)
            AND NOT EXISTS(SELECT 1 FROM auth_security_events e WHERE e.user_id=d.user_id AND e.legal_hold=1)
            AND NOT EXISTS(SELECT 1 FROM campaign_authorization_audit a WHERE a.legal_hold=1 AND (a.actor_id=d.user_id OR a.subject_id=d.user_id OR a.campaign_id IN (SELECT id FROM campaigns WHERE owner_id=d.user_id)))
            AND NOT EXISTS(SELECT 1 FROM campaign_membership_events a WHERE a.legal_hold=1 AND (a.actor_id=d.user_id OR a.subject_id=d.user_id OR a.campaign_id IN (SELECT id FROM campaigns WHERE owner_id=d.user_id)))
            AND NOT EXISTS(SELECT 1 FROM campaign_disputes a WHERE (a.legal_hold=1 OR a.resolved_at IS NULL) AND (a.reporter_id=d.user_id OR a.resolved_by=d.user_id OR a.campaign_id IN (SELECT id FROM campaigns WHERE owner_id=d.user_id)))
            AND NOT EXISTS(SELECT 1 FROM staff_authorization_audit a WHERE a.legal_hold=1 AND (a.actor_id=d.user_id OR a.subject_id=d.user_id))
            AND NOT EXISTS(SELECT 1 FROM campaigns c WHERE c.owner_id=d.user_id AND ${sharedDeletionCampaign})
          )`,
          )
          .bind(jobId, profileDigest, exportDigest, at, requestId, candidate, at),
        ...statements.map((sql) =>
          db
            .prepare(sql)
            .bind(...(sql.includes("?3") ? [candidate, jobId, tombstoneId] : [candidate, jobId])),
        ),
      ]);
      return guard?.meta.changes === 1;
    },

    async drainMediaJobs() {
      const db = binding.withSession("first-primary");
      const jobs = await db
        .prepare(
          "SELECT id,profile_digest,export_digest FROM account_deletion_media_jobs ORDER BY created_at,id LIMIT 10",
        )
        .all<MediaJob>();
      let completed = 0;
      let pending = 0;
      for (const job of jobs.results) {
        try {
          if (
            ![job.profile_digest, job.export_digest].every((digest) =>
              /^[0-9a-f]{64}$/.test(digest),
            )
          ) {
            throw new Error("Invalid cleanup digest");
          }
          const exports = await media.list({
            prefix: privateExportPrefix(job.export_digest) + "jobs/",
            limit: 100,
          });
          await media.delete([
            privateLoadoutKey(job.profile_digest),
            privatePictureKey(job.profile_digest),
            privateExportKey(job.export_digest),
            ...exports.objects.map((object) => object.key),
          ]);
          if (exports.truncated) {
            pending++;
            continue;
          }
          await db.prepare("DELETE FROM account_deletion_media_jobs WHERE id=?").bind(job.id).run();
          completed++;
        } catch {
          // A retry is safe even if one or more objects were already removed.
          pending++;
        }
      }
      return { completed, pending };
    },
  };
}
