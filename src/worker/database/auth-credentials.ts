import { normalizedAuthEmail } from "@/worker/lib/auth/email-identity";
import { z } from "zod";
import { authTokenPattern, hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";
import { hashPassword, verifyPassword } from "@/worker/lib/auth/password";

const versionSchema = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/);
const legalVersions = z.strictObject({
  termsVersion: versionSchema,
  privacyVersion: versionSchema,
});
// A fixed dummy digest makes a well-formed attempt cost the same KDF when an
// account is unknown or cannot use password sign-in. It never grants access.
const dummyHash = "scrypt-v1$" + "0".repeat(32) + "$" + "0".repeat(64);
type PasswordCandidate = { user_id: string; password_hash: string; revision: number };

const enrollment = z.strictObject({
  email: normalizedAuthEmail,
  displayName: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine((value) => !/\p{Cc}/u.test(value)),
  password: z.string().max(1024),
  termsVersion: versionSchema,
  privacyVersion: versionSchema,
  acceptsTerms: z.literal(true),
  acceptsPrivacy: z.literal(true),
  ageAttested: z.literal(true),
});

export type RegistrationPolicy = z.infer<typeof legalVersions>;

// Fixed query grammar; callers never control a SQL fragment.
const resetEligibility =
  "purpose = 'reset_password' AND consumed_at IS NULL AND created_at <= ? AND expires_at > ? " +
  "AND EXISTS (SELECT 1 FROM auth_identities i JOIN auth_password_credentials p ON p.user_id = i.user_id " +
  "WHERE i.user_id = auth_action_tokens.user_id AND i.email = auth_action_tokens.issued_to " +
  "AND i.email_verified_at IS NOT NULL)";

/** Private credential operations. Before exposing a route, require authoritative
 * feature flags, anti-abuse admission, and uniform responses for all accounts. */
export function createAuthCredentialStore(binding: D1Database) {
  const primary = () => binding.withSession("first-primary");

  async function provePassword(email: string, password: string, verified: boolean) {
    const parsed = normalizedAuthEmail.safeParse(email);
    if (!parsed.success) return null;
    const lookup =
      "SELECT p.user_id, p.password_hash, p.revision FROM auth_password_credentials p " +
      "JOIN auth_identities i ON i.user_id = p.user_id " +
      "WHERE i.email = ? AND i.email_verified_at " +
      (verified ? "IS NOT NULL" : "IS NULL");
    const candidate = await primary().prepare(lookup).bind(parsed.data).first<PasswordCandidate>();
    const matches = await verifyPassword(password, candidate?.password_hash ?? dummyHash);
    if (!matches || !candidate) return null;
    const current = await primary()
      .prepare(lookup + " AND p.user_id = ? AND p.revision = ?")
      .bind(parsed.data, candidate.user_id, candidate.revision)
      .first<PasswordCandidate>();
    if (current?.password_hash !== candidate.password_hash) return null;
    return { userId: candidate.user_id, credentialRevision: candidate.revision };
  }

  return {
    async register(input: unknown, policy: RegistrationPolicy, now: Date) {
      const allowed = legalVersions.parse(policy);
      const data = enrollment.parse(input);
      const createdAt = now.getTime();
      if (
        !Number.isSafeInteger(createdAt) ||
        createdAt <= 0 ||
        allowed.termsVersion !== data.termsVersion ||
        allowed.privacyVersion !== data.privacyVersion
      ) {
        throw new Error("Registration policy acceptance is not current");
      }

      const passwordHash = await hashPassword(data.password);
      const id = crypto.randomUUID();
      const session = primary();
      // A duplicate canonical email rolls back the entire batch: no orphan
      // user, parallel identity, or half-written credential can be left behind.
      await session.batch([
        session
          .prepare(
            "INSERT INTO users (id, display_name, created_at, updated_at) VALUES (?, ?, ?, ?)",
          )
          .bind(id, data.displayName, createdAt, createdAt),
        session
          .prepare("INSERT INTO auth_identities (user_id, email) VALUES (?, ?)")
          .bind(id, data.email),
        session
          .prepare(
            "INSERT INTO auth_password_credentials (user_id, password_hash, updated_at) VALUES (?, ?, ?)",
          )
          .bind(id, passwordHash, createdAt),
        session
          .prepare(
            "INSERT INTO auth_registration_acceptances (user_id, terms_version, privacy_version, age_attested, accepted_at) VALUES (?, ?, ?, 1, ?)",
          )
          .bind(id, allowed.termsVersion, allowed.privacyVersion, createdAt),
      ]);
      // Registration does not create a session or mark an address verified.
      return { userId: id };
    },

    /**
     * Private first-factor proof only. No session, cookie, or MFA bypass.
     * A future caller must rate-limit before hashing and recheck the
     * credential revision atomically before issuing a session after MFA.
     */
    async verifyFirstFactor(email: string, password: string) {
      return provePassword(email, password, true);
    },

    /** Password proof for verification email only. Never used to sign in. */
    async authorizeVerificationResend(email: string, password: string) {
      return provePassword(email, password, false);
    },

    async resetPassword(token: string, newPassword: string, now: Date): Promise<boolean> {
      const at = now.getTime();
      if (!authTokenPattern.test(token) || !Number.isSafeInteger(at) || at <= 0) return false;
      const digest = await hashOpaqueAuthToken(token);
      // Don't perform a costly KDF for a random or expired token, and check
      // the same eligibility again atomically after deriving the credential.
      const collectible = await primary()
        .prepare(
          "SELECT 1 AS present FROM auth_action_tokens WHERE token_hash = ? AND " +
            resetEligibility,
        )
        .bind(digest, at, at)
        .first<number>("present");
      if (!collectible) return false;

      const passwordHash = await hashPassword(newPassword);
      const claim = crypto.randomUUID();
      const claimedUser =
        "SELECT user_id FROM auth_action_tokens WHERE token_hash = ? AND redemption_id = ?";
      const session = primary();
      const [claimed, credential] = await session.batch([
        session
          .prepare(
            "UPDATE auth_action_tokens SET consumed_at = ?, redemption_id = ? WHERE token_hash = ? AND " +
              resetEligibility,
          )
          .bind(at, claim, digest, at, at),
        session
          .prepare(
            "UPDATE auth_password_credentials SET password_hash = ?, revision = revision + 1, updated_at = ? WHERE user_id = (" +
              claimedUser +
              ")",
          )
          .bind(passwordHash, at, digest, claim),
        session
          .prepare(
            "INSERT INTO auth_security_events(id,user_id,kind,created_at,notice_state,next_attempt_at) SELECT 'password-reset:'||user_id||':'||revision,user_id,'password-reset',?,'pending',? FROM auth_password_credentials WHERE user_id=(" +
              claimedUser +
              ")",
          )
          .bind(at, at, digest, claim),
        session
          .prepare(
            "UPDATE auth_web_sessions SET revoked_at = max(?, created_at) WHERE revoked_at IS NULL AND user_id = (" +
              claimedUser +
              ")",
          )
          .bind(at, digest, claim),
        session
          .prepare(
            "UPDATE auth_native_session_families SET revoked_at = max(?, created_at) WHERE revoked_at IS NULL AND user_id = (" +
              claimedUser +
              ")",
          )
          .bind(at, digest, claim),
        session
          .prepare(
            "DELETE FROM auth_email_codes WHERE consumed_at IS NULL AND user_id = (" +
              claimedUser +
              ")",
          )
          .bind(digest, claim),
        session
          .prepare(
            "DELETE FROM auth_action_tokens WHERE consumed_at IS NULL AND purpose IN ('reset_password', 'magic_sign_in') AND user_id = (" +
              claimedUser +
              ")",
          )
          .bind(digest, claim),
      ]);
      return claimed.meta.changes === 1 && credential.meta.changes === 1;
    },
  };
}
