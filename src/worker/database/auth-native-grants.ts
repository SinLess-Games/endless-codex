import { webSessionMfaScope, nativeSourceIsNonStaff } from "@/worker/database/auth-session-policy";
import { isNativeRedirectUri } from "@/shared/auth/native-callback";
import {
  createNativeTokenMaterial,
  nativeAccessLifetime,
  nativeFamilyLifetime,
} from "@/worker/database/auth-native-sessions";
import {
  authTokenPattern,
  createOpaqueAuthToken,
  hashOpaqueAuthToken,
} from "@/worker/lib/auth/opaque-token";
import { s256PkceChallengePattern, verifyPkceChallenge } from "@/worker/lib/auth/pkce";

const lifetime = 120_000;
const liveWebSession =
  "s.revoked_at IS NULL AND s.created_at <= ? AND s.expires_at > ? AND i.email_verified_at IS NOT NULL AND " +
  webSessionMfaScope("s") +
  nativeSourceIsNonStaff;
type ClientBinding = { clientId: string; redirectUri: string };

function validBinding({ clientId, redirectUri }: ClientBinding) {
  return (
    /^[A-Za-z0-9._-]{1,64}$/.test(clientId) &&
    isNativeRedirectUri(redirectUri, (raw) => new URL(raw))
  );
}

const timeIsValid = (at: number) => Number.isSafeInteger(at) && at > 0;

/** Private, S256-only native authorization-code persistence. Issuance requires a
 * trusted client/redirect registry and completed web authentication (including
 * role-based MFA). Redemption atomically consumes the code and mints a family. */
export function createAuthNativeGrantStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");
  return {
    async issue(webToken: string, client: ClientBinding, challenge: string, now: Date) {
      const at = now.getTime();
      if (
        !validBinding(client) ||
        !authTokenPattern.test(webToken) ||
        !s256PkceChallengePattern.test(challenge) ||
        !timeIsValid(at)
      )
        return null;
      const code = createOpaqueAuthToken();
      const [codeHash, webHash] = await Promise.all([code, webToken].map(hashOpaqueAuthToken));
      const issued = await primary()
        .prepare(
          "INSERT INTO auth_native_grants (code_hash,user_id,web_session_id,client_id,redirect_uri,challenge,created_at,expires_at) " +
            "SELECT ?, s.user_id, s.id, ?, ?, ?, ?, ? FROM auth_web_sessions s JOIN auth_identities i ON i.user_id = s.user_id " +
            "WHERE s.token_hash = ? AND " +
            liveWebSession,
        )
        .bind(
          codeHash,
          client.clientId,
          client.redirectUri,
          challenge,
          at,
          at + lifetime,
          webHash,
          at,
          at,
        )
        .run();
      return issued.meta.changes === 1 ? { code, expiresAt: new Date(at + lifetime) } : null;
    },

    async redeem(code: string, client: ClientBinding, verifier: string, now: Date) {
      const at = now.getTime();
      if (!validBinding(client) || !authTokenPattern.test(code) || !timeIsValid(at)) return null;
      const digest = await hashOpaqueAuthToken(code);
      const eligible =
        "code_hash = ? AND client_id = ? AND redirect_uri = ? AND consumed_at IS NULL AND created_at <= ? AND expires_at > ?";
      const conditions = [digest, client.clientId, client.redirectUri, at, at];
      const wanted = await primary()
        .prepare("SELECT challenge FROM auth_native_grants WHERE " + eligible)
        .bind(...conditions)
        .first<string>("challenge");
      if (!wanted || !(await verifyPkceChallenge(verifier, wanted))) return null;
      const redemptionId = crypto.randomUUID();
      const familyId = crypto.randomUUID();
      const tokens = await createNativeTokenMaterial();
      const db = primary();
      const [used, family, token] = await db.batch([
        db
          .prepare(
            "UPDATE auth_native_grants SET consumed_at = ?, redemption_id = ? WHERE " +
              eligible +
              " AND challenge = ? AND EXISTS (" +
              "SELECT 1 FROM auth_web_sessions s JOIN auth_identities i ON i.user_id = s.user_id WHERE " +
              "s.id = auth_native_grants.web_session_id AND s.user_id = auth_native_grants.user_id AND " +
              liveWebSession +
              ")",
          )
          .bind(at, redemptionId, ...conditions, wanted, at, at),
        db
          .prepare(
            "INSERT INTO auth_native_session_families (id,user_id,client_id,created_at,expires_at) " +
              "SELECT ?, user_id, client_id, ?, ? FROM auth_native_grants WHERE code_hash = ? AND redemption_id = ?",
          )
          .bind(familyId, at, at + nativeFamilyLifetime, digest, redemptionId),
        db
          .prepare(
            "INSERT INTO auth_native_session_tokens (id,family_id,access_hash,refresh_hash,created_at,access_expires_at) " +
              "SELECT ?, id, ?, ?, ?, ? FROM auth_native_session_families WHERE id = ?",
          )
          .bind(
            tokens.id,
            tokens.accessHash,
            tokens.refreshHash,
            at,
            at + nativeAccessLifetime,
            familyId,
          ),
      ]);
      return used.meta.changes === 1 && family.meta.changes === 1 && token.meta.changes === 1
        ? {
            accessToken: tokens.accessToken,
            refreshToken: tokens.refreshToken,
            accessExpiresAt: new Date(at + nativeAccessLifetime),
            refreshExpiresAt: new Date(at + nativeFamilyLifetime),
          }
        : null;
    },
  };
}
