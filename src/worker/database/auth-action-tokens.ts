import {
  authTokenPattern,
  createOpaqueAuthToken,
  hashOpaqueAuthToken,
} from "@/worker/lib/auth/opaque-token";
import { authActionPurposes } from "./schema";

export type AuthActionPurpose = (typeof authActionPurposes)[number];
const lifetime = 15 * 60 * 1000;

/** Private primitives. Public flows must pair redemption with the authorized
 * identity action in one D1 transaction before a route can use this store. */
export function createAuthActionTokenStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");

  async function issueForContact(userId: string, purpose: AuthActionPurpose, now: Date) {
    const at = now.getTime();
    if (!authActionPurposes.includes(purpose) || !Number.isSafeInteger(at)) {
      throw new RangeError("Invalid auth action");
    }
    const token = createOpaqueAuthToken();
    const hash = await hashOpaqueAuthToken(token);
    const address = await primary()
      .prepare(
        "INSERT INTO auth_action_tokens (token_hash, user_id, purpose, issued_to, created_at, expires_at) " +
          "SELECT ?, user_id, ?, email, ?, ? FROM auth_identities WHERE user_id = ? " +
          "AND ((? = 'verify_email' AND email_verified_at IS NULL) OR (? <> 'verify_email' AND email_verified_at IS NOT NULL)) " +
          "RETURNING issued_to",
      )
      .bind(hash, purpose, at, at + lifetime, userId, purpose, purpose)
      .first<string>("issued_to");
    return address ? { token, address } : null;
  }

  return {
    issueForContact,

    async issueResetForVerifiedEmail(email: string, now: Date) {
      const at = now.getTime();
      if (!Number.isSafeInteger(at) || at <= 0) return null;
      const token = createOpaqueAuthToken();
      const hash = await hashOpaqueAuthToken(token);
      // Recheck the submitted canonical address and password eligibility in
      // the same write so address changes cannot redirect a recovery send.
      const address = await primary()
        .prepare(
          "INSERT INTO auth_action_tokens (token_hash, user_id, purpose, issued_to, created_at, expires_at) " +
            "SELECT ?, i.user_id, 'reset_password', i.email, ?, ? FROM auth_identities i " +
            "JOIN auth_password_credentials p ON p.user_id = i.user_id " +
            "WHERE i.email = ? AND i.email_verified_at IS NOT NULL RETURNING issued_to",
        )
        .bind(hash, at, at + lifetime, email)
        .first<string>("issued_to");
      return address ? { token, address } : null;
    },

    async issue(userId: string, purpose: AuthActionPurpose, now: Date) {
      const action = await issueForContact(userId, purpose, now);
      return action?.token ?? null;
    },

    async verifyEmail(token: string, now: Date): Promise<boolean> {
      const at = now.getTime();
      if (!authTokenPattern.test(token) || !Number.isSafeInteger(at) || at <= 0) return false;
      const hash = await hashOpaqueAuthToken(token);
      const session = primary();
      // D1 batches execute transactionally. A failed statement rolls both back.
      const [identity] = await session.batch([
        session
          .prepare(
            "UPDATE auth_identities SET email_verified_at = ? WHERE email_verified_at IS NULL " +
              "AND EXISTS (SELECT 1 FROM auth_action_tokens t WHERE t.token_hash = ? " +
              "AND t.purpose = 'verify_email' AND t.consumed_at IS NULL AND t.created_at <= ? AND t.expires_at > ? " +
              "AND t.user_id = auth_identities.user_id AND t.issued_to = auth_identities.email)",
          )
          .bind(at, hash, at, at),
        session
          .prepare(
            "UPDATE auth_action_tokens SET consumed_at = ? WHERE token_hash = ? AND purpose = 'verify_email' " +
              "AND consumed_at IS NULL AND created_at <= ? AND expires_at > ? " +
              "AND EXISTS (SELECT 1 FROM auth_identities i WHERE i.user_id = auth_action_tokens.user_id " +
              "AND i.email = auth_action_tokens.issued_to AND i.email_verified_at = ?)",
          )
          .bind(at, hash, at, at, at),
      ]);
      return identity.meta.changes === 1;
    },

    async consume(token: string, purpose: AuthActionPurpose, now: Date): Promise<string | null> {
      const at = now.getTime();
      if (
        !authActionPurposes.includes(purpose) ||
        !authTokenPattern.test(token) ||
        !Number.isSafeInteger(at)
      )
        return null;
      return primary()
        .prepare(
          "UPDATE auth_action_tokens SET consumed_at = ? WHERE token_hash = ? AND purpose = ? " +
            "AND consumed_at IS NULL AND created_at <= ? AND expires_at > ? " +
            "AND EXISTS (SELECT 1 FROM auth_identities WHERE user_id = auth_action_tokens.user_id " +
            "AND email = auth_action_tokens.issued_to " +
            "AND ((? = 'verify_email' AND email_verified_at IS NULL) OR (? <> 'verify_email' AND email_verified_at IS NOT NULL))) " +
            "RETURNING user_id",
        )
        .bind(at, await hashOpaqueAuthToken(token), purpose, at, at, purpose, purpose)
        .first<string>("user_id");
    },
  };
}
