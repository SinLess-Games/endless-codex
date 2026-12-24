const policies = {
  password: { max: 6, ms: 600_000 },
  registration: { max: 3, ms: 1_800_000 },
  registrationIp: { max: 5, ms: 1_800_000 },
  authIp: { max: 6, ms: 60_000 },
  authenticator: { max: 6, ms: 300_000 },
  recoveryCode: { max: 5, ms: 900_000 },
  verificationEmail: { max: 3, ms: 1_800_000 },
  recoveryEmail: { max: 3, ms: 1_800_000 },
  emailSignIn: { max: 3, ms: 1_800_000 },
  accountExport: { max: 6, ms: 600_000 },
  accountDeletion: { max: 4, ms: 600_000 },
  accountDeletionRecovery: { max: 6, ms: 600_000 },
} as const;

type Scope = keyof typeof policies;
const encoding = new TextEncoder();

function validKey(key: CryptoKey) {
  const algorithm = key.algorithm as HmacKeyAlgorithm;
  return (
    algorithm.name === "HMAC" &&
    algorithm.hash.name === "SHA-256" &&
    algorithm.length >= 256 &&
    !key.extractable &&
    key.usages.includes("sign")
  );
}

/** Primary-only, atomic admission before password hashing, MFA, or mail
 * issuance. Use a canonical identifier for known and unknown addresses and
 * a verified account identifier for MFA. This is not a replacement for edge
 * admission, bot checks, or platform-wide request budgets. */
export function createAuthAdmissionStore(binding: D1Database, key: CryptoKey) {
  if (!validKey(key)) throw new TypeError("Invalid auth admission key");
  const primary = () => binding.withSession("first-primary");

  return {
    async consume(scope: Scope, subject: string, now: Date): Promise<boolean> {
      const at = now.getTime();
      if (
        !Object.hasOwn(policies, scope) ||
        !subject ||
        subject.length > 254 ||
        !Number.isSafeInteger(at) ||
        at <= 0
      )
        return false;
      const { max, ms } = policies[scope];
      const mac = new Uint8Array(
        await crypto.subtle.sign(
          "HMAC",
          key,
          encoding.encode(JSON.stringify(["endless-codex/auth/admission/v1", scope, subject])),
        ),
      );
      const hash = Array.from(mac, (byte) => byte.toString(16).padStart(2, "0")).join("");
      const allowed = await primary()
        .prepare(
          "INSERT INTO auth_admission_buckets (scope_hash, window_started_at, expires_at, hits) VALUES (?, ?, ?, 1) " +
            "ON CONFLICT (scope_hash) DO UPDATE SET " +
            "window_started_at = CASE WHEN auth_admission_buckets.expires_at <= excluded.window_started_at THEN excluded.window_started_at ELSE auth_admission_buckets.window_started_at END, " +
            "expires_at = CASE WHEN auth_admission_buckets.expires_at <= excluded.window_started_at THEN excluded.expires_at ELSE auth_admission_buckets.expires_at END, " +
            "hits = CASE WHEN auth_admission_buckets.expires_at <= excluded.window_started_at THEN 1 ELSE auth_admission_buckets.hits + 1 END " +
            "WHERE auth_admission_buckets.window_started_at <= excluded.window_started_at AND " +
            "(auth_admission_buckets.expires_at <= excluded.window_started_at OR auth_admission_buckets.hits < ?)",
        )
        .bind(hash, at, at + ms, max)
        .run();
      return allowed.meta.changes === 1;
    },

    async purgeExpired(now: Date): Promise<number> {
      const at = now.getTime();
      if (!Number.isSafeInteger(at) || at <= 0) return 0;
      const { meta } = await primary()
        .prepare(
          "DELETE FROM auth_admission_buckets WHERE scope_hash IN (" +
            "SELECT scope_hash FROM auth_admission_buckets WHERE expires_at <= ? ORDER BY expires_at LIMIT 100)",
        )
        .bind(at)
        .run();
      return meta.changes;
    },
  };
}
