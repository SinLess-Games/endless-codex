import {
  authTokenPattern,
  createOpaqueAuthToken,
  hashOpaqueAuthToken,
} from "@/worker/lib/auth/opaque-token";

export const nativeAccessLifetime = 900_000;
export const nativeFamilyLifetime = 2_592_000_000;
const clientPattern = /^[A-Za-z0-9._-]{1,64}$/;
const familyActive =
  "f.client_id = ? AND f.revoked_at IS NULL AND f.created_at <= ? AND f.expires_at > ?";
const identityActive =
  " AND EXISTS (SELECT 1 FROM auth_identities i WHERE i.user_id = f.user_id AND i.email_verified_at IS NOT NULL)";

export async function createNativeTokenMaterial() {
  const accessToken = createOpaqueAuthToken();
  const refreshToken = createOpaqueAuthToken();
  const [accessHash, refreshHash] = await Promise.all(
    [accessToken, refreshToken].map(hashOpaqueAuthToken),
  );
  return { accessToken, refreshToken, accessHash, refreshHash, id: crypto.randomUUID() };
}

/** Private native session storage. Clients must serialize refresh per family:
 * reuse of an already-rotated credential revokes all tokens in that family. */
export function createAuthNativeSessionStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");
  return {
    async findActive(accessToken: string, clientId: string, now: Date) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(accessToken) ||
        !clientPattern.test(clientId) ||
        !Number.isSafeInteger(at) ||
        at <= 0
      )
        return null;
      const hash = await hashOpaqueAuthToken(accessToken);
      return primary()
        .prepare(
          "SELECT f.id AS familyId, f.user_id AS userId FROM auth_native_session_tokens t " +
            "JOIN auth_native_session_families f ON f.id = t.family_id WHERE t.access_hash = ? " +
            "AND t.refresh_used_at IS NULL AND t.created_at <= ? AND t.access_expires_at > ? AND " +
            familyActive +
            identityActive,
        )
        .bind(hash, at, at, clientId, at, at)
        .first<{ familyId: string; userId: string }>();
    },

    async refresh(refreshToken: string, clientId: string, now: Date) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(refreshToken) ||
        !clientPattern.test(clientId) ||
        !Number.isSafeInteger(at) ||
        at <= 0
      )
        return null;
      const [digest, next] = await Promise.all([
        hashOpaqueAuthToken(refreshToken),
        createNativeTokenMaterial(),
      ]);
      const claim = crypto.randomUUID();
      const db = primary();
      const [used, successor] = await db.batch([
        db
          .prepare(
            "UPDATE auth_native_session_tokens SET refresh_used_at = ?, rotation_id = ? WHERE refresh_hash = ? " +
              "AND refresh_used_at IS NULL AND created_at <= ? AND EXISTS (" +
              "SELECT 1 FROM auth_native_session_families f WHERE f.id = auth_native_session_tokens.family_id AND " +
              familyActive +
              identityActive +
              ")",
          )
          .bind(at, claim, digest, at, clientId, at, at),
        db
          .prepare(
            "INSERT INTO auth_native_session_tokens (id,family_id,access_hash,refresh_hash,created_at,access_expires_at) " +
              "SELECT ?, f.id, ?, ?, ?, min(?, f.expires_at) FROM auth_native_session_tokens t " +
              "JOIN auth_native_session_families f ON f.id = t.family_id WHERE t.refresh_hash = ? AND t.rotation_id = ? " +
              "RETURNING access_expires_at",
          )
          .bind(
            next.id,
            next.accessHash,
            next.refreshHash,
            at,
            at + nativeAccessLifetime,
            digest,
            claim,
          ),
        db
          .prepare(
            "UPDATE auth_native_session_families SET revoked_at = max(?, created_at) WHERE client_id = ? AND revoked_at IS NULL " +
              "AND created_at <= ? AND expires_at > ? AND id = (SELECT family_id FROM auth_native_session_tokens " +
              "WHERE refresh_hash = ? AND refresh_used_at IS NOT NULL AND refresh_used_at <= ? AND rotation_id <> ?)",
          )
          .bind(at, clientId, at, at, digest, at, claim),
      ]);
      const row = successor.results[0] as { access_expires_at?: number } | undefined;
      return used.meta.changes === 1 && successor.meta.changes === 1 && row?.access_expires_at
        ? {
            accessToken: next.accessToken,
            refreshToken: next.refreshToken,
            accessExpiresAt: new Date(row.access_expires_at),
          }
        : null;
    },

    async revokeFamily(userId: string, familyId: string, now: Date) {
      const at = now.getTime();
      if (!Number.isSafeInteger(at) || at <= 0) return false;
      const { meta } = await primary()
        .prepare(
          "UPDATE auth_native_session_families SET revoked_at = max(?, created_at) WHERE user_id = ? AND id = ? AND revoked_at IS NULL",
        )
        .bind(at, userId, familyId)
        .run();
      return meta.changes === 1;
    },
  };
}
