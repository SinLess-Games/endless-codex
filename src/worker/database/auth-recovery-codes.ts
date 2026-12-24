import { createAuthSecurityHistory } from "@/worker/database/auth-security-history";
import { authTokenPattern, hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import { createRecoveryCode, digestRecoveryCode } from "@/worker/lib/auth/recovery-code";

const recoveryCount = 10;
const recent = 300_000;
const sources =
  "FROM auth_web_sessions s JOIN auth_totp_factors f ON f.user_id = s.user_id AND f.factor_id = s.totp_factor_id " +
  "JOIN auth_identities i ON i.user_id = s.user_id ";
const eligible =
  "WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.created_at > ? AND s.created_at <= ? " +
  "AND s.expires_at > ? AND f.confirmed_at IS NOT NULL AND i.email_verified_at IS NOT NULL";

/** Private rotation operation. The web route must enforce session-bound CSRF
 * and no-store responses. Only a recent authenticator (not a recovery code)
 * session may replace codes. Plaintext is returned once and never persisted. */
export function createAuthRecoveryCodeStore(binding: D1Database) {
  return {
    async rotate(sessionToken: string, now: Date) {
      const at = now.getTime();
      if (!authTokenPattern.test(sessionToken) || !Number.isSafeInteger(at) || at <= 0) return null;

      const digest = await hashOpaqueAuthToken(sessionToken);
      const codes = Array.from({ length: recoveryCount }, createRecoveryCode);
      const hashes = await Promise.all(codes.map(digestRecoveryCode));
      const args = [digest, at - recent, at, at];
      const db = binding.withSession("first-primary");
      const [, insert] = await db.batch([
        db
          .prepare(
            "DELETE FROM auth_recovery_codes WHERE consumed_at IS NULL AND user_id IN (SELECT s.user_id " +
              sources +
              eligible +
              ")",
          )
          .bind(...args),
        db
          .prepare(
            "WITH candidates(code_hash) AS (VALUES " +
              hashes.map(() => "(?)").join(",") +
              ") " +
              "INSERT INTO auth_recovery_codes (code_hash, user_id, factor_id, created_at) " +
              "SELECT candidates.code_hash, s.user_id, f.factor_id, ? " +
              sources +
              " CROSS JOIN candidates " +
              eligible,
          )
          .bind(...hashes, at, ...args),
      ]);
      if (insert.meta.changes !== recoveryCount) return null;
      const userId = await db
        .prepare("SELECT user_id FROM auth_web_sessions WHERE token_hash=?")
        .bind(digest)
        .first<string>("user_id");
      if (userId)
        await createAuthSecurityHistory(binding).record(userId, "recovery-codes-changed", now);
      return codes;
    },
  };
}
