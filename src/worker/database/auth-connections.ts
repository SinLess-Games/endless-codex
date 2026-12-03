import {
  authTokenPattern,
  createOpaqueAuthToken,
  hashOpaqueAuthToken,
} from "@/worker/lib/auth/opaque-token";
import { decodeTotpEnvelope, unsealTotpSeed } from "@/worker/lib/auth/totp-seal";

export const connectionProviderFlags = {
  discord: "authDiscord",
  google: "authGoogle",
  github: "authGitHub",
} as const;
export type ConnectionProvider = keyof typeof connectionProviderFlags;
export const isConnectionProvider = (input: string): input is ConnectionProvider =>
  Object.hasOwn(connectionProviderFlags, input);
const lifetime = 300_000;
const binds =
  "s.token_hash=? AND s.revoked_at IS NULL AND s.created_at<=? AND s.expires_at>? " +
  "AND i.email_verified_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM auth_totp_factors f " +
  "WHERE f.user_id=s.user_id AND f.confirmed_at IS NOT NULL AND f.factor_id<>coalesce(s.mfa_verified_factor_id,''))";
const sessionSources =
  "auth_web_sessions s JOIN auth_identities i ON i.user_id=s.user_id " +
  "JOIN auth_password_credentials p ON p.user_id=s.user_id";
const intentSession =
  "EXISTS (SELECT 1 FROM " +
  sessionSources +
  " WHERE s.id=auth_connection_intents.session_id AND s.user_id=auth_connection_intents.user_id " +
  "AND p.revision=auth_connection_intents.password_revision AND " +
  binds +
  ")";
const openIntent = "hash=? AND provider=? AND claim_id IS NULL AND created_at<=? AND expires_at>?";
const statePattern = /^[A-Za-z0-9._~-]{24,2048}$/;

function validExternalId(value: string) {
  return (
    value.length >= 1 && value.length <= 255 && value.trim() === value && !/\p{Cc}/u.test(value)
  );
}

/** Private connection transitions. Only a trusted OAuth callback may pass a
 * provider subject; an incoming email address is never an account binding. */
export function createAuthConnectionStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");

  return {
    async list(sessionToken: string, now: Date): Promise<ConnectionProvider[]> {
      const at = now.getTime();
      if (!authTokenPattern.test(sessionToken) || !Number.isSafeInteger(at) || at <= 0) return [];
      const { results } = await primary()
        .prepare(
          "SELECT DISTINCT a.provider FROM auth_provider_accounts a " +
            "JOIN auth_web_sessions s ON s.user_id=a.user_id " +
            "JOIN auth_identities i ON i.user_id=s.user_id WHERE " +
            binds +
            " ORDER BY a.provider",
        )
        .bind(await hashOpaqueAuthToken(sessionToken), at, at)
        .all<{ provider: string }>();
      return results.map(({ provider }) => provider).filter(isConnectionProvider);
    },

    async begin(
      proof: { userId: string; credentialRevision: number },
      sessionToken: string,
      provider: ConnectionProvider,
      now: Date,
    ) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(sessionToken) ||
        !isConnectionProvider(provider) ||
        !Number.isSafeInteger(at) ||
        at <= 0 ||
        !Number.isSafeInteger(proof.credentialRevision) ||
        proof.credentialRevision < 1
      )
        return null;
      const token = createOpaqueAuthToken();
      const [hash, sessionHash] = await Promise.all([token, sessionToken].map(hashOpaqueAuthToken));
      const result = await primary()
        .prepare(
          "INSERT INTO auth_connection_intents(hash,user_id,session_id,password_revision,provider,created_at,expires_at) " +
            "SELECT ?,s.user_id,s.id,p.revision,?,?,? FROM " +
            sessionSources +
            " WHERE s.user_id=? AND p.revision=? AND " +
            binds,
        )
        .bind(
          hash,
          provider,
          at,
          at + lifetime,
          proof.userId,
          proof.credentialRevision,
          sessionHash,
          at,
          at,
        )
        .run();
      return result.meta.changes === 1 ? token : null;
    },

    async unlink(
      proof: { userId: string; credentialRevision: number },
      sessionToken: string,
      provider: ConnectionProvider,
      fallbackKey: CryptoKey,
      now: Date,
      signal?: AbortSignal,
    ) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(sessionToken) ||
        !isConnectionProvider(provider) ||
        !Number.isSafeInteger(at) ||
        at <= 0 ||
        !Number.isSafeInteger(proof.credentialRevision) ||
        proof.credentialRevision < 1
      )
        return false;

      // Ordinary OAuth cannot create a session for an MFA account. Do not treat
      // an OAuth row, password-reset link or isolated passkey as a usable backup.
      // Require the already configured password+authenticator sign-in path.
      const db = primary();
      const factor = await db
        .prepare(
          "SELECT factor_id, sealed_seed FROM auth_totp_factors WHERE user_id=? " +
            "AND key_version=1 AND confirmed_at<=?",
        )
        .bind(proof.userId, at)
        .first<{ factor_id: string; sealed_seed: string }>();
      if (!factor) return false;
      try {
        const seed = await unsealTotpSeed(
          fallbackKey,
          { userId: proof.userId, factorId: factor.factor_id, keyVersion: 1 },
          decodeTotpEnvelope(factor.sealed_seed),
        );
        seed.fill(0);
      } catch {
        return false;
      }

      const sessionHash = await hashOpaqueAuthToken(sessionToken);
      const auditId = crypto.randomUUID();
      const auditClaim =
        "EXISTS (SELECT 1 FROM auth_connection_events WHERE id=? AND action='unlinked')";
      const flagIsEnabled =
        "AND (SELECT enabled FROM feature_flag_changes WHERE key=? ORDER BY revision DESC LIMIT 1)=1 ";
      signal?.throwIfAborted();
      const [audit, removed] = await db.batch([
        db
          .prepare(
            "INSERT INTO auth_connection_events(id,user_id,provider,action,created_at) " +
              "SELECT ?, s.user_id, ?, 'unlinked', ? FROM " +
              sessionSources +
              " WHERE s.user_id=? AND p.revision=? AND " +
              binds +
              " AND s.mfa_verified_factor_id=? " +
              "AND EXISTS (SELECT 1 FROM auth_totp_factors f WHERE f.user_id=s.user_id " +
              "AND f.factor_id=s.mfa_verified_factor_id AND f.key_version=1 " +
              "AND f.sealed_seed=? AND f.confirmed_at<=?) " +
              flagIsEnabled +
              flagIsEnabled +
              "AND (SELECT COUNT(*) FROM auth_provider_accounts WHERE user_id=s.user_id AND provider=?)=1",
          )
          .bind(
            auditId,
            provider,
            at,
            proof.userId,
            proof.credentialRevision,
            sessionHash,
            at,
            at,
            factor.factor_id,
            factor.sealed_seed,
            at,
            "authEmailPassword",
            "authAccountLinking",
            provider,
          ),
        db
          .prepare(
            "DELETE FROM auth_provider_accounts WHERE user_id=? AND provider=? AND " + auditClaim,
          )
          .bind(proof.userId, provider, auditId),
        db
          .prepare(
            "UPDATE auth_connection_intents SET claim_id=? WHERE user_id=? AND provider=? " +
              "AND claim_id IS NULL AND " +
              auditClaim,
          )
          .bind(auditId, proof.userId, provider, auditId),
      ]);
      return audit.meta.changes === 1 && removed.meta.changes === 1;
    },

    async bindOAuthState(
      intent: string,
      sessionToken: string,
      provider: ConnectionProvider,
      state: string,
      now: Date,
    ) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(intent) ||
        !authTokenPattern.test(sessionToken) ||
        !isConnectionProvider(provider) ||
        !statePattern.test(state) ||
        !Number.isSafeInteger(at) ||
        at <= 0
      )
        return false;
      const [hash, sessionHash, stateHash] = await Promise.all(
        [intent, sessionToken, state].map(hashOpaqueAuthToken),
      );
      const result = await primary()
        .prepare(
          "UPDATE auth_connection_intents SET state_hash=? WHERE " +
            openIntent +
            " AND state_hash IS NULL AND " +
            intentSession,
        )
        .bind(stateHash, hash, provider, at, at, sessionHash, at, at)
        .run();
      return result.meta.changes === 1;
    },

    async complete(
      intent: string,
      sessionToken: string,
      provider: ConnectionProvider,
      state: string,
      providerAccountId: string,
      now: Date,
    ) {
      const at = now.getTime();
      if (
        !authTokenPattern.test(intent) ||
        !authTokenPattern.test(sessionToken) ||
        !isConnectionProvider(provider) ||
        !statePattern.test(state) ||
        !validExternalId(providerAccountId) ||
        !Number.isSafeInteger(at) ||
        at <= 0
      )
        return false;
      const [hash, sessionHash, stateHash] = await Promise.all(
        [intent, sessionToken, state].map(hashOpaqueAuthToken),
      );
      const claim = crypto.randomUUID();
      const db = primary();
      const [used, link, audit] = await db.batch([
        db
          .prepare(
            "UPDATE auth_connection_intents SET claim_id=? WHERE " +
              openIntent +
              " AND state_hash=? AND " +
              intentSession +
              " AND NOT EXISTS (SELECT 1 FROM auth_provider_accounts pa WHERE " +
              "pa.provider=auth_connection_intents.provider AND (pa.provider_account_id=? OR pa.user_id=auth_connection_intents.user_id))",
          )
          .bind(claim, hash, provider, at, at, stateHash, sessionHash, at, at, providerAccountId),
        db
          .prepare(
            "INSERT INTO auth_provider_accounts(provider,provider_account_id,user_id,linked_at) " +
              "SELECT provider,?,user_id,? FROM auth_connection_intents WHERE hash=? AND claim_id=?",
          )
          .bind(providerAccountId, at, hash, claim),
        db
          .prepare(
            "INSERT INTO auth_connection_events(id,user_id,provider,action,created_at) " +
              "SELECT ?,user_id,provider,'linked',? FROM auth_connection_intents WHERE hash=? AND claim_id=?",
          )
          .bind(claim, at, hash, claim),
      ]);
      return used.meta.changes === 1 && link.meta.changes === 1 && audit.meta.changes === 1;
    },
  };
}
