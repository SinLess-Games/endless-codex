export const securityRetentionMs = 90 * 24 * 60 * 60 * 1000;
const leaseMs = 5 * 60_000;
const noticeKinds = [
  "password-reset",
  "browser-signin",
  "native-signin",
  "provider-linked",
  "provider-unlinked",
  "mfa-enrolled",
  "passkey-enrolled",
  "passkey-revoked",
  "recovery-codes-changed",
] as const;
export type NoticeKind = (typeof noticeKinds)[number];
type Notice = { id: string; kind: NoticeKind; email: string; attempts: number };
export type SecurityNoticeDelivery = (
  kind: NoticeKind,
  recipient: string,
  id: string,
) => Promise<unknown>;
export function createAuthSecurityHistory(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");
  return {
    async reconcile(now: Date, noticesStartAt: number = now.getTime()) {
      const cutoff = now.getTime() - securityRetentionMs;
      const db = primary();
      const sources = [
        ["registered", "auth_registration_acceptances", "user_id", "accepted_at", "none", "1"],
        [
          "email-verified",
          "auth_identities",
          "user_id",
          "email_verified_at",
          "none",
          "email_verified_at IS NOT NULL",
        ],
        [
          "password-reset",
          "auth_password_credentials",
          "user_id||':'||revision",
          "updated_at",
          "pending",
          "revision>1",
        ],
        ["browser-signin", "auth_web_sessions", "id", "created_at", "pending", "1"],
        ["native-signin", "auth_native_session_families", "id", "created_at", "pending", "1"],
        [
          "session-revoked",
          "auth_web_sessions",
          "id",
          "revoked_at",
          "none",
          "revoked_at IS NOT NULL",
        ],
        [
          "native-revoked",
          "auth_native_session_families",
          "id",
          "revoked_at",
          "none",
          "revoked_at IS NOT NULL",
        ],
        [
          "provider-linked",
          "auth_connection_events",
          "id",
          "created_at",
          "pending",
          "action='linked'",
        ],
        [
          "provider-unlinked",
          "auth_connection_events",
          "id",
          "created_at",
          "pending",
          "action='unlinked'",
        ],
        [
          "mfa-enrolled",
          "auth_totp_factors",
          "factor_id",
          "confirmed_at",
          "pending",
          "confirmed_at IS NOT NULL",
        ],
        [
          "passkey-enrolled",
          "auth_passkeys",
          "user_id||':'||confirmed_at",
          "confirmed_at",
          "pending",
          "confirmed_at IS NOT NULL",
        ],
        [
          "passkey-revoked",
          "auth_passkeys",
          "user_id||':'||revoked_at",
          "revoked_at",
          "pending",
          "revoked_at IS NOT NULL",
        ],
      ];
      for (const [kind, table, key, time, state, where] of sources) {
        // Source identifiers stay server-side. No credentials appear in event payloads.
        await db
          .prepare(
            "WITH candidates AS (SELECT ?||':'||(" +
              key +
              ") AS event_id,user_id," +
              time +
              " AS at FROM " +
              table +
              " WHERE " +
              where +
              " AND " +
              time +
              ">?) INSERT OR IGNORE INTO auth_security_events(id,user_id,kind,created_at,notice_state,next_attempt_at) SELECT event_id,user_id,?,at,CASE WHEN at>=? THEN ? ELSE 'none' END,at FROM candidates WHERE NOT EXISTS(SELECT 1 FROM auth_security_events e WHERE e.id=candidates.event_id) ORDER BY at DESC LIMIT 100",
          )
          .bind(kind, cutoff, kind, noticesStartAt, state)
          .run();
      }
    },
    async list(userId: string, now: Date) {
      const { results } = await primary()
        .prepare(
          "SELECT kind,created_at FROM auth_security_events WHERE user_id=? AND (legal_hold=1 OR created_at>?) ORDER BY created_at DESC,id DESC LIMIT 100",
        )
        .bind(userId, now.getTime() - securityRetentionMs)
        .all<{ kind: string; created_at: number }>();
      return results;
    },
    async record(
      userId: string,
      kind: "signin-failed" | "locked-out" | "recovery-codes-changed",
      now: Date,
    ) {
      const at = now.getTime();
      await primary()
        .prepare(
          "INSERT INTO auth_security_events(id,user_id,kind,created_at,notice_state,next_attempt_at) SELECT lower(hex(randomblob(16))), user_id, ?, ?, ?, ? FROM auth_identities WHERE user_id=?",
        )
        .bind(kind, at, kind === "recovery-codes-changed" ? "pending" : "none", at, userId)
        .run();
    },
    async process(deliver: SecurityNoticeDelivery, now: Date) {
      const at = now.getTime();
      const db = primary();
      const lease = crypto.randomUUID();
      // One atomic claim with a bounded lease; no token, email or body is persisted.
      const row = await db
        .prepare(
          "UPDATE auth_security_events SET notice_state='sending',attempts=attempts+1,lease=?,next_attempt_at=? WHERE id=(SELECT e.id FROM auth_security_events e JOIN auth_identities i ON i.user_id=e.user_id WHERE e.notice_state IN ('pending','sending') AND e.next_attempt_at<=? AND e.attempts<5 AND i.email_verified_at IS NOT NULL ORDER BY e.created_at,e.id LIMIT 1) RETURNING id,kind,attempts,(SELECT email FROM auth_identities WHERE user_id=auth_security_events.user_id) AS email",
        )
        .bind(lease, at + leaseMs, at)
        .first<Notice>();
      if (!row) return false;
      try {
        if (!noticeKinds.includes(row.kind)) throw Error("Unexpected notice kind");
        await deliver(row.kind, row.email, row.id);
        await db
          .prepare(
            "UPDATE auth_security_events SET notice_state='sent',lease=NULL WHERE id=? AND lease=?",
          )
          .bind(row.id, lease)
          .run();
      } catch {
        await db
          .prepare(
            "UPDATE auth_security_events SET notice_state=CASE WHEN attempts>=5 THEN 'failed' ELSE 'pending' END,lease=NULL,next_attempt_at=? WHERE id=? AND lease=?",
          )
          .bind(at + Math.min(60 * 60_000, leaseMs * 2 ** row.attempts), row.id, lease)
          .run();
      }
      return true;
    },
    async cleanup(now: Date) {
      const db = primary();
      const at = now.getTime();
      await db.batch([
        db
          .prepare(
            "UPDATE auth_security_events SET notice_state='failed',lease=NULL WHERE id IN (SELECT id FROM auth_security_events WHERE notice_state='sending' AND attempts>=5 AND next_attempt_at<=? LIMIT 100)",
          )
          .bind(at),
        db
          .prepare(
            "DELETE FROM auth_security_events WHERE id IN (SELECT id FROM auth_security_events WHERE legal_hold=0 AND created_at<=? ORDER BY created_at LIMIT 100)",
          )
          .bind(at - securityRetentionMs),
        db
          .prepare(
            "DELETE FROM auth_admission_buckets WHERE scope_hash IN (SELECT scope_hash FROM auth_admission_buckets WHERE expires_at<=? ORDER BY expires_at LIMIT 100)",
          )
          .bind(at),
        db
          .prepare(
            "DELETE FROM auth_connection_events WHERE id IN (SELECT id FROM auth_connection_events WHERE created_at<=? AND NOT EXISTS (SELECT 1 FROM auth_security_events s WHERE s.user_id=auth_connection_events.user_id AND s.legal_hold=1) ORDER BY created_at LIMIT 100)",
          )
          .bind(at - securityRetentionMs),
      ]);
    },
  };
}
