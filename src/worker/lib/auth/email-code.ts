export const emailCodePattern = /^[0-9]{6}$/;
export const emailCodeLifetimeMs = 600_000;

export function createEmailCode() {
  const range = 1_000_000;
  const limit = Math.floor(2 ** 32 / range) * range;
  const value = new Uint32Array(1);
  do {
    crypto.getRandomValues(value);
  } while (value[0] >= limit);
  return String(value[0] % range).padStart(6, "0");
}

const encoder = new TextEncoder();

export async function emailCodeMac(key: CryptoKey, challengeHash: string, code: string) {
  const algorithm = key.algorithm as HmacKeyAlgorithm;
  if (
    algorithm.name !== "HMAC" ||
    algorithm.hash.name !== "SHA-256" ||
    algorithm.length < 256 ||
    key.extractable ||
    !key.usages.includes("sign")
  )
    throw new TypeError("Invalid email code key");
  if (!/^[a-f0-9]{64}$/.test(challengeHash) || !emailCodePattern.test(code))
    throw new TypeError("Invalid email code input");
  const unsigned = encoder.encode("endless-codex/auth/email-code/v1/" + challengeHash + "/" + code);
  return Array.from(new Uint8Array(await crypto.subtle.sign("HMAC", key, unsigned)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
