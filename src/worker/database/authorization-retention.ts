import { securityRetentionMs } from "./auth-security-history";

/** Bounded maintenance. Holds never expire automatically, and pending disputes
 * have no retention clock until resolved. No payload leaves D1. */
export async function cleanupAuthorizationRetention(binding: D1Database, now: Date) {
  const cutoff = now.getTime() - securityRetentionMs;
  if (!Number.isSafeInteger(cutoff) || cutoff <= 0) return;
  const db = binding.withSession("first-primary");
  await db.batch([
    ...[
      "campaign_authorization_audit",
      "campaign_membership_events",
      "staff_authorization_audit",
    ].map((table) =>
      db
        .prepare(
          "DELETE FROM " +
            table +
            " WHERE id IN (SELECT id FROM " +
            table +
            " WHERE legal_hold=0 AND recorded_at<=? ORDER BY recorded_at,id LIMIT 100)",
        )
        .bind(cutoff),
    ),
    db
      .prepare(
        "DELETE FROM campaign_disputes WHERE id IN (SELECT id FROM campaign_disputes WHERE legal_hold=0 AND resolved_at IS NOT NULL AND resolved_at<=? ORDER BY resolved_at,id LIMIT 100)",
      )
      .bind(cutoff),
  ]);
}
