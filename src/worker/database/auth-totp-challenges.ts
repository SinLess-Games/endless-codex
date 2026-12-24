import { playerWebSessionMs, staffWebSessionMs } from "@/worker/lib/auth/web-session-lifetime";
import { digestRecoveryCode } from "@/worker/lib/auth/recovery-code";
import {
  authTokenPattern,
  createOpaqueAuthToken,
  hashOpaqueAuthToken,
} from "@/worker/lib/auth/opaque-token";
import { matchTotpStep } from "@/worker/lib/auth/totp";
import { decodeTotpEnvelope, unsealTotpSeed } from "@/worker/lib/auth/totp-seal";

const challengeLifetime = 300_000;
const sessionExpirySql =
  "CASE WHEN EXISTS (SELECT 1 FROM staff_role_assignments a WHERE a.user_id=auth_totp_challenges.user_id AND a.revoked_at IS NULL AND a.role<>'owner') THEN ? ELSE ? END";
const factors =
  "auth_totp_factors f JOIN auth_password_credentials p ON p.user_id = f.user_id " +
  "JOIN auth_identities i ON i.user_id = f.user_id";
const active =
  "f.confirmed_at IS NOT NULL AND f.confirmed_at <= ? AND i.email_verified_at IS NOT NULL";
const bound =
  "f.user_id = auth_totp_challenges.user_id AND f.factor_id = auth_totp_challenges.factor_id " +
  "AND p.revision = auth_totp_challenges.credential_revision";
const challengeWindow =
  "auth_totp_challenges.consumed_at IS NULL AND auth_totp_challenges.created_at <= ? AND auth_totp_challenges.expires_at > ?";
type FactorRow = {
  user_id: string;
  factor_id: string;
  sealed_seed: string;
  key_version: number;
  last_accepted_step: number;
};

/** Private password + authenticator exchange. The caller must apply admission,
 * session-bound origin/CSRF, and secure same-browser cookie handling. */
export function createAuthTotpChallengeStore(
  binding: D1Database,
  readKey: (version: number) => Promise<CryptoKey | null>,
) {
  const primary = () => binding.withSession("first-primary");

  return {
    async begin(
      proof: { userId: string; credentialRevision: number },
      browserToken: string,
      now: Date,
    ) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(browserToken) ||
        !Number.isSafeInteger(at) ||
        at <= 0 ||
        !Number.isSafeInteger(proof.credentialRevision) ||
        proof.credentialRevision < 1
      )
        return null;

      const token = createOpaqueAuthToken();
      const [digest, browserDigest] = await Promise.all(
        [token, browserToken].map(hashOpaqueAuthToken),
      );
      const result = await primary()
        .prepare(
          "INSERT INTO auth_totp_challenges (token_hash, browser_hash, user_id, factor_id, credential_revision, created_at, expires_at) " +
            "SELECT ?, ?, f.user_id, f.factor_id, p.revision, ?, ? FROM " +
            factors +
            " WHERE f.user_id = ? AND p.revision = ? AND " +
            active,
        )
        .bind(
          digest,
          browserDigest,
          at,
          at + challengeLifetime,
          proof.userId,
          proof.credentialRevision,
          at,
        )
        .run();
      return result.meta.changes === 1
        ? { token, expiresAt: new Date(at + challengeLifetime) }
        : null;
    },

    async admissionSubject(token: string, browserToken: string, now: Date) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(token) ||
        !authTokenPattern.test(browserToken) ||
        !Number.isSafeInteger(at) ||
        at <= 0
      )
        return null;
      const [digest, browserDigest] = await Promise.all(
        [token, browserToken].map(hashOpaqueAuthToken),
      );
      return primary()
        .prepare(
          "SELECT f.user_id FROM auth_totp_challenges CROSS JOIN " +
            factors +
            " WHERE " +
            bound +
            " AND token_hash = ? AND browser_hash = ? AND " +
            challengeWindow +
            " AND " +
            active,
        )
        .bind(digest, browserDigest, at, at, at)
        .first<string>("user_id");
    },

    async complete(token: string, browserToken: string, code: string, now: Date) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(token) ||
        !authTokenPattern.test(browserToken) ||
        !/^[0-9]{6}$/.test(code) ||
        !Number.isSafeInteger(at) ||
        at <= 0
      )
        return null;

      const [digest, browserDigest] = await Promise.all(
        [token, browserToken].map(hashOpaqueAuthToken),
      );
      const row = await primary()
        .prepare(
          "SELECT f.user_id, f.factor_id, f.sealed_seed, f.key_version, f.last_accepted_step FROM auth_totp_challenges CROSS JOIN " +
            factors +
            " WHERE " +
            bound +
            " AND token_hash = ? AND browser_hash = ? AND " +
            challengeWindow +
            " AND " +
            active,
        )
        .bind(digest, browserDigest, at, at, at)
        .first<FactorRow>();
      if (!row) return null;
      const key = await readKey(row.key_version);
      if (!key) return null;
      const seed = await unsealTotpSeed(
        key,
        { userId: row.user_id, factorId: row.factor_id, keyVersion: row.key_version },
        decodeTotpEnvelope(row.sealed_seed),
      );
      const step = await matchTotpStep(seed, code, now, row.last_accepted_step);
      if (step === null) return null;

      const claimId = crypto.randomUUID();
      const sessionId = crypto.randomUUID();
      const sessionToken = createOpaqueAuthToken();
      const sessionHash = await hashOpaqueAuthToken(sessionToken);
      const db = primary();
      const claimed =
        "SELECT user_id FROM auth_totp_challenges WHERE token_hash = ? AND claim_id = ?";
      // D1 executes this batch as a transaction. The claim condition rechecks
      // the password revision, exact factor, and monotonic code step at write
      // time. A password reset after this transaction revokes its new session.
      const [claim, factor, session] = await db.batch([
        db
          .prepare(
            "UPDATE auth_totp_challenges SET consumed_at = ?, claim_id = ? WHERE token_hash = ? AND browser_hash = ? AND " +
              challengeWindow +
              " AND EXISTS (SELECT 1 FROM " +
              factors +
              " WHERE " +
              bound +
              " AND " +
              active +
              " AND f.key_version = ? AND f.sealed_seed = ? AND f.last_accepted_step < ?)",
          )
          .bind(
            at,
            claimId,
            digest,
            browserDigest,
            at,
            at,
            at,
            row.key_version,
            row.sealed_seed,
            step,
          ),
        db
          .prepare(
            "UPDATE auth_totp_factors SET last_accepted_step = ? WHERE user_id = (" +
              claimed +
              ") AND factor_id = ?",
          )
          .bind(step, digest, claimId, row.factor_id),
        db
          .prepare(
            "INSERT INTO auth_web_sessions (id, token_hash, user_id, created_at, expires_at, totp_factor_id,mfa_verified_factor_id) " +
              "SELECT ?, ?, user_id, ?, " +
              sessionExpirySql +
              ", factor_id, factor_id FROM auth_totp_challenges WHERE token_hash = ? AND claim_id = ? RETURNING expires_at",
          )
          .bind(
            sessionId,
            sessionHash,
            at,
            at + staffWebSessionMs,
            at + playerWebSessionMs,
            digest,
            claimId,
          ),
      ]);

      return claim.meta.changes === 1 && factor.meta.changes === 1 && session.meta.changes === 1
        ? {
            token: sessionToken,
            expiresAt: new Date(Number((session.results[0] as { expires_at: number }).expires_at)),
          }
        : null;
    },

    async completeWithRecovery(token: string, browserToken: string, code: string, now: Date) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(token) ||
        !authTokenPattern.test(browserToken) ||
        !Number.isSafeInteger(at) ||
        at <= 0
      )
        return null;

      const codeHash = await digestRecoveryCode(code);
      if (!codeHash) return null;
      const [digest, browserDigest] = await Promise.all(
        [token, browserToken].map(hashOpaqueAuthToken),
      );
      const claimId = crypto.randomUUID();
      const sessionId = crypto.randomUUID();
      const sessionToken = createOpaqueAuthToken();
      const sessionHash = await hashOpaqueAuthToken(sessionToken);
      const db = primary();
      const [claim, consumed, session] = await db.batch([
        db
          .prepare(
            "UPDATE auth_totp_challenges SET consumed_at = ?, claim_id = ? WHERE token_hash = ? AND browser_hash = ? AND " +
              challengeWindow +
              " AND EXISTS (SELECT 1 FROM " +
              factors +
              " WHERE " +
              bound +
              " AND " +
              active +
              ") AND EXISTS (SELECT 1 FROM auth_recovery_codes r WHERE r.code_hash = ? " +
              "AND r.user_id = auth_totp_challenges.user_id AND r.factor_id = auth_totp_challenges.factor_id " +
              "AND r.consumed_at IS NULL AND r.created_at <= ?)",
          )
          .bind(at, claimId, digest, browserDigest, at, at, at, codeHash, at),
        db
          .prepare(
            "UPDATE auth_recovery_codes SET consumed_at = ? WHERE code_hash = ? AND EXISTS " +
              "(SELECT 1 FROM auth_totp_challenges c WHERE c.token_hash = ? AND c.claim_id = ?)",
          )
          .bind(at, codeHash, digest, claimId),
        db
          .prepare(
            "INSERT INTO auth_web_sessions (id, token_hash, user_id, created_at, expires_at, mfa_verified_factor_id) " +
              "SELECT ?, ?, user_id, ?, " +
              sessionExpirySql +
              ", factor_id FROM auth_totp_challenges WHERE token_hash = ? AND claim_id = ? RETURNING expires_at",
          )
          .bind(
            sessionId,
            sessionHash,
            at,
            at + staffWebSessionMs,
            at + playerWebSessionMs,
            digest,
            claimId,
          ),
      ]);
      return claim.meta.changes === 1 && consumed.meta.changes === 1 && session.meta.changes === 1
        ? {
            token: sessionToken,
            expiresAt: new Date(Number((session.results[0] as { expires_at: number }).expires_at)),
          }
        : null;
    },
  };
}
