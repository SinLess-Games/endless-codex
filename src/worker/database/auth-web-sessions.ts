import { playerWebSessionMs } from "@/worker/lib/auth/web-session-lifetime";
import { webSessionMfaScope } from "@/worker/database/auth-session-policy";
import {
  authTokenPattern,
  createOpaqueAuthToken,
  hashOpaqueAuthToken,
} from "@/worker/lib/auth/opaque-token";

type SessionRow = {
  id: string;
  user_id: string;
  created_at: number;
  expires_at: number;
};

/**
 * Private persistence only. Upstream authentication must establish identity and
 * choose the session lifetime. No public routes or cookie handling live here.
 */
export function createAuthWebSessionStore(binding: D1Database) {
  // Start each operation at the primary so another request's revocation cannot
  // be missed due to replica lag.
  const primary = () => binding.withSession("first-primary");

  async function save(token: string, userId: string, createdAt: Date, expiresAt: Date) {
    const start = createdAt.getTime();
    const end = expiresAt.getTime();
    if (
      !authTokenPattern.test(token) ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      end <= start
    ) {
      throw new RangeError("Invalid session token or validity window");
    }

    const id = crypto.randomUUID();
    await primary()
      .prepare(
        "INSERT INTO auth_web_sessions (id, token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(id, await hashOpaqueAuthToken(token), userId, start, end)
      .run();
    return id;
  }

  return {
    save,

    async saveVerifiedOAuth(token: string, userId: string, createdAt: Date, expiresAt: Date) {
      const start = createdAt.getTime();
      const end = expiresAt.getTime();
      if (
        !authTokenPattern.test(token) ||
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        end <= start
      )
        return false;
      const inserted = await primary()
        .prepare(
          "INSERT INTO auth_web_sessions (id, token_hash, user_id, created_at, expires_at) " +
            "SELECT ?, ?, i.user_id, ?, ? FROM auth_identities i WHERE i.user_id = ? " +
            "AND i.email_verified_at IS NOT NULL AND NOT EXISTS (" +
            "SELECT 1 FROM auth_totp_factors f WHERE f.user_id = i.user_id AND f.confirmed_at IS NOT NULL) AND NOT EXISTS (SELECT 1 FROM staff_role_assignments a WHERE a.user_id=i.user_id AND a.revoked_at IS NULL)",
        )
        .bind(crypto.randomUUID(), await hashOpaqueAuthToken(token), start, end, userId)
        .run();
      return inserted.meta.changes === 1;
    },

    // Single-factor sessions are only for verified players who haven't
    // enrolled MFA. Check the password revision, staff grant, and factor in
    // the same write so a reset, promotion, or enrollment cannot race login.
    async createVerifiedPlayerPasswordSession(
      proof: { userId: string; credentialRevision: number },
      now: Date,
    ) {
      const at = now.getTime();
      if (
        !Number.isSafeInteger(at) ||
        at <= 0 ||
        !Number.isSafeInteger(proof.credentialRevision) ||
        proof.credentialRevision < 1
      )
        return null;
      const expiresAt = new Date(at + playerWebSessionMs);
      const token = createOpaqueAuthToken();
      const inserted = await primary()
        .prepare(
          "INSERT INTO auth_web_sessions (id, token_hash, user_id, created_at, expires_at) " +
            "SELECT ?, ?, i.user_id, ?, ? FROM auth_identities i " +
            "JOIN auth_password_credentials p ON p.user_id = i.user_id " +
            "WHERE i.user_id = ? AND i.email_verified_at IS NOT NULL AND p.revision = ? " +
            "AND NOT EXISTS (SELECT 1 FROM auth_totp_factors f WHERE f.user_id = i.user_id AND f.confirmed_at IS NOT NULL) " +
            "AND NOT EXISTS (SELECT 1 FROM staff_role_assignments a WHERE a.user_id = i.user_id AND a.revoked_at IS NULL)",
        )
        .bind(
          crypto.randomUUID(),
          await hashOpaqueAuthToken(token),
          at,
          expiresAt.getTime(),
          proof.userId,
          proof.credentialRevision,
        )
        .run();
      return inserted.meta.changes === 1 ? { token, expiresAt } : null;
    },

    async requiresMfa(userId: string) {
      return (
        (await primary()
          .prepare(
            "SELECT 1 AS present WHERE EXISTS (SELECT 1 FROM auth_totp_factors WHERE user_id = ? AND confirmed_at IS NOT NULL) OR EXISTS (SELECT 1 FROM staff_role_assignments WHERE user_id = ? AND revoked_at IS NULL)",
          )
          .bind(userId, userId)
          .first<number>("present")) === 1
      );
    },

    async create(userId: string, createdAt: Date, expiresAt: Date) {
      const token = createOpaqueAuthToken();
      return { id: await save(token, userId, createdAt, expiresAt), token };
    },

    async findActive(token: string, now: Date) {
      const at = now.getTime();
      if (!authTokenPattern.test(token) || !Number.isSafeInteger(at)) return null;

      const row = await primary()
        .prepare(
          "SELECT s.id, s.user_id, s.created_at, s.expires_at FROM auth_web_sessions s " +
            "WHERE s.token_hash = ? AND s.created_at <= ? AND s.expires_at > ? AND s.revoked_at IS NULL " +
            "AND " +
            webSessionMfaScope("s"),
        )
        .bind(await hashOpaqueAuthToken(token), at, at)
        .first<SessionRow>();

      if (!row) return null;
      return {
        id: row.id,
        userId: row.user_id,
        createdAt: new Date(row.created_at),
        expiresAt: new Date(row.expires_at),
      };
    },

    async revoke(token: string, now: Date): Promise<boolean> {
      const at = now.getTime();
      if (!authTokenPattern.test(token) || !Number.isSafeInteger(at)) return false;

      const { meta } = await primary()
        .prepare(
          "UPDATE auth_web_sessions SET revoked_at = max(?, created_at) WHERE token_hash = ? AND revoked_at IS NULL",
        )
        .bind(at, await hashOpaqueAuthToken(token))
        .run();
      return meta.changes === 1;
    },

    async revokeAllForUser(userId: string, now: Date): Promise<number> {
      const at = now.getTime();
      if (!Number.isSafeInteger(at)) throw new RangeError("Invalid revocation time");

      // Revoke existing rows in one write. Do not leave a session active merely
      // because another request created it with a slightly later clock.
      const { meta } = await primary()
        .prepare(
          "UPDATE auth_web_sessions SET revoked_at = max(?, created_at) WHERE user_id = ? AND revoked_at IS NULL",
        )
        .bind(at, userId)
        .run();
      return meta.changes;
    },
  };
}
