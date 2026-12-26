import {
  createEmailCode,
  emailCodeLifetimeMs,
  emailCodeMac,
  emailCodePattern,
} from "@/worker/lib/auth/email-code";
import { normalizedAuthEmail } from "@/worker/lib/auth/email-identity";
import { authTokenPattern, hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";

const nowIsValid = (at: number) => Number.isSafeInteger(at) && at > 0;

/** Private, email possession only. Value is not an authorization grant or MFA
 * and must not directly issue a session; a route must enforce roles and MFA. */
export function createAuthEmailCodeStore(binding: D1Database, key: CryptoKey) {
  const primary = () => binding.withSession("first-primary");
  return {
    async issue(email: string, challengeToken: string, now: Date) {
      const at = now.getTime();
      const parsed = normalizedAuthEmail.safeParse(email);
      if (!parsed.success || !authTokenPattern.test(challengeToken) || !nowIsValid(at)) return null;
      const code = createEmailCode();
      const challengeHash = await hashOpaqueAuthToken(challengeToken);
      const mac = await emailCodeMac(key, challengeHash, code);
      const address = await primary()
        .prepare(
          "INSERT INTO auth_email_codes (challenge_hash,user_id,issued_to,code_mac,created_at,expires_at) " +
            "SELECT ?, user_id, email, ?, ?, ? FROM auth_identities WHERE email = ? " +
            "AND email_verified_at IS NOT NULL ON CONFLICT(challenge_hash) DO NOTHING RETURNING issued_to",
        )
        .bind(challengeHash, mac, at, at + emailCodeLifetimeMs, parsed.data)
        .first<string>("issued_to");
      return address ? { address, code, challengeHash } : null;
    },

    async verify(challengeToken: string, code: string, now: Date) {
      const at = now.getTime();
      if (!authTokenPattern.test(challengeToken) || !emailCodePattern.test(code) || !nowIsValid(at))
        return null;
      const hash = await hashOpaqueAuthToken(challengeToken);
      const supplied = await emailCodeMac(key, hash, code);
      // Increment the guess count and consume a match in one write; two
      // concurrent correct guesses can never both obtain a proof.
      const checked = await primary()
        .prepare(
          "UPDATE auth_email_codes SET attempts = attempts + 1, consumed_at = CASE WHEN code_mac = ? THEN ? ELSE NULL END " +
            "WHERE challenge_hash = ? AND consumed_at IS NULL AND attempts < 5 AND created_at <= ? AND expires_at > ? " +
            "AND EXISTS (SELECT 1 FROM auth_identities i WHERE i.user_id = auth_email_codes.user_id " +
            "AND i.email = auth_email_codes.issued_to AND i.email_verified_at IS NOT NULL) " +
            "RETURNING user_id, consumed_at",
        )
        .bind(supplied, at, hash, at, at)
        .first<{ user_id: string; consumed_at: number | null }>();
      return checked?.consumed_at === at ? { userId: checked.user_id } : null;
    },
  };
}
