import { createTotpSeed, matchTotpStep } from "@/worker/lib/auth/totp";
import {
  decodeTotpEnvelope,
  encodeTotpEnvelope,
  sealTotpSeed,
  unsealTotpSeed,
} from "@/worker/lib/auth/totp-seal";

type Factor = {
  sealed_seed: string;
  key_version: number;
  last_accepted_step: number | null;
};
type EnrollmentProof = { sessionId: string; passwordRevision: number };
type ReadKey = (version: number) => Promise<CryptoKey | null>;
const enrollmentLifetime = 10 * 60 * 1000;
const pending = "confirmed_at IS NULL AND created_at <= ? AND enrollment_expires_at > ?";
const active = "confirmed_at IS NOT NULL AND confirmed_at <= ?";
const verified =
  " AND EXISTS (SELECT 1 FROM auth_identities i WHERE i.user_id = auth_totp_factors.user_id AND i.email_verified_at IS NOT NULL)";
/**
 * Private factor state, not an authentication or enrollment endpoint.
 * Callers must resolve the trusted account and recent authorization, enforce
 * attempt limits, and atomically link successful checks to a scoped challenge
 * before using any result to issue sessions or authorize security changes.
 */
export function createAuthTotpFactorStore(binding: D1Database, readKey: ReadKey) {
  const primary = () => binding.withSession("first-primary");

  async function accept(
    userId: string,
    factorId: string,
    code: string,
    now: Date,
    enrolling: boolean,
    sessionId?: string,
  ) {
    const at = now.getTime();
    if (!Number.isSafeInteger(at) || at <= 0 || !/^[0-9]{6}$/.test(code)) return false;
    const state = enrolling ? pending : active;
    const times = enrolling ? [at, at] : [at];
    const enrollmentScope = !enrolling
      ? ""
      : sessionId
        ? " AND enrollment_session_id = ? AND EXISTS (SELECT 1 FROM auth_web_sessions s " +
          "JOIN auth_password_credentials p ON p.user_id = s.user_id WHERE s.id = auth_totp_factors.enrollment_session_id " +
          "AND s.user_id = auth_totp_factors.user_id AND s.revoked_at IS NULL AND s.created_at <= ? AND s.expires_at > ? " +
          "AND p.revision = auth_totp_factors.enrollment_password_revision)"
        : " AND enrollment_session_id IS NULL";
    const scopeParams = enrolling && sessionId ? [sessionId, at, at] : [];

    const row = await primary()
      .prepare(
        "SELECT sealed_seed, key_version, last_accepted_step FROM auth_totp_factors WHERE user_id = ? AND factor_id = ? AND " +
          state +
          verified +
          enrollmentScope,
      )
      .bind(userId, factorId, ...times, ...scopeParams)
      .first<Factor>();
    if (!row) return false;
    const key = await readKey(row.key_version);
    if (!key) return false;
    const seed = await unsealTotpSeed(
      key,
      { userId, factorId, keyVersion: row.key_version },
      decodeTotpEnvelope(row.sealed_seed),
    );
    const step = await matchTotpStep(seed, code, now, row.last_accepted_step ?? -1);
    if (step === null) return false;

    const confirmation = enrolling ? crypto.randomUUID() : null;
    const assignment = enrolling
      ? "confirmed_at = ?, last_accepted_step = ?, confirmation_id = ?"
      : "last_accepted_step = ?";
    const values = enrolling ? [at, step, confirmation] : [step];
    const db = primary();
    const update = db
      .prepare(
        "UPDATE auth_totp_factors SET " +
          assignment +
          " WHERE user_id = ? AND factor_id = ? AND key_version = ? AND sealed_seed = ? AND " +
          state +
          verified +
          enrollmentScope +
          " AND coalesce(last_accepted_step, -1) < ?",
      )
      .bind(
        ...values,
        userId,
        factorId,
        row.key_version,
        row.sealed_seed,
        ...times,
        ...scopeParams,
        step,
      );
    if (!enrolling) return (await update.run()).meta.changes === 1;
    const confirmed =
      " AND EXISTS (SELECT 1 FROM auth_totp_factors WHERE user_id = ? AND factor_id = ? AND confirmation_id = ?)";
    // Account sessions issued before enrollment cannot outlive the policy change.
    const [written] = await db.batch([
      update,
      db
        .prepare(
          "UPDATE auth_web_sessions SET revoked_at = max(?,created_at) WHERE user_id = ? AND revoked_at IS NULL" +
            confirmed,
        )
        .bind(at, userId, userId, factorId, confirmation),
      db
        .prepare(
          "UPDATE auth_native_session_families SET revoked_at = max(?,created_at) WHERE user_id = ? AND revoked_at IS NULL" +
            confirmed,
        )
        .bind(at, userId, userId, factorId, confirmation),
    ]);
    return written.meta.changes === 1;
  }

  return {
    async beginEnrollment(userId: string, keyVersion: number, now: Date, proof?: EnrollmentProof) {
      const at = now.getTime();
      if (
        !Number.isSafeInteger(at) ||
        at <= 0 ||
        !Number.isSafeInteger(keyVersion) ||
        keyVersion < 1
      ) {
        return null;
      }
      const key = await readKey(keyVersion);
      if (!key) return null;
      const factorId = crypto.randomUUID();
      const seed = createTotpSeed();
      const sealed = await sealTotpSeed(key, { userId, factorId, keyVersion }, seed);
      const expiresAt = at + (proof ? 300_000 : enrollmentLifetime);
      const eligibility = proof
        ? " AND EXISTS (SELECT 1 FROM auth_web_sessions s JOIN auth_password_credentials p ON p.user_id = s.user_id " +
          "WHERE s.user_id = auth_identities.user_id AND s.id = ? AND s.revoked_at IS NULL AND s.created_at <= ? AND s.expires_at > ? AND p.revision = ?)"
        : "";
      const required = proof ? [proof.sessionId, at, at, proof.passwordRevision] : [];
      const result = await primary()
        .prepare(
          "INSERT INTO auth_totp_factors (user_id, factor_id, sealed_seed, key_version, created_at, enrollment_expires_at, enrollment_session_id, enrollment_password_revision) " +
            "SELECT user_id, ?, ?, ?, ?, ?, ?, ? FROM auth_identities WHERE user_id = ? AND email_verified_at IS NOT NULL" +
            eligibility +
            " " +
            "ON CONFLICT (user_id) DO UPDATE SET factor_id = excluded.factor_id, sealed_seed = excluded.sealed_seed, " +
            "key_version = excluded.key_version, created_at = excluded.created_at, enrollment_expires_at = excluded.enrollment_expires_at, " +
            "enrollment_session_id = excluded.enrollment_session_id, enrollment_password_revision = excluded.enrollment_password_revision " +
            "WHERE auth_totp_factors.confirmed_at IS NULL AND auth_totp_factors.enrollment_expires_at <= excluded.created_at",
        )
        .bind(
          factorId,
          encodeTotpEnvelope(sealed),
          keyVersion,
          at,
          expiresAt,
          proof?.sessionId ?? null,
          proof?.passwordRevision ?? null,
          userId,
          ...required,
        )
        .run();
      // Seed is returned only once in memory for trusted setup, never read back
      // in plaintext or exposed through a public route.
      return result.meta.changes === 1 ? { factorId, seed, expiresAt: new Date(expiresAt) } : null;
    },

    confirmEnrollment(
      userId: string,
      factorId: string,
      code: string,
      now: Date,
      sessionId?: string,
    ) {
      return accept(userId, factorId, code, now, true, sessionId);
    },

    consumeCode(userId: string, factorId: string, code: string, now: Date) {
      return accept(userId, factorId, code, now, false);
    },
  };
}
