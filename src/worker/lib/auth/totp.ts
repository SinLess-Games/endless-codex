const stepMs = 30_000;
const seedBytes = 20;
const encoding = new TextEncoder();

export function createTotpSeed() {
  return crypto.getRandomValues(new Uint8Array(seedBytes));
}

async function codeAt(key: CryptoKey, step: number) {
  const counter = new ArrayBuffer(8);
  new DataView(counter).setBigUint64(0, BigInt(step));
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const offset = digest[digest.length - 1] & 0xf;
  const value = new DataView(digest.buffer).getUint32(offset) & 0x7fff_ffff;
  return String(value % 1_000_000).padStart(6, "0");
}

function equalCode(left: string, right: string) {
  const a = encoding.encode(left);
  const b = encoding.encode(right);
  let difference = 0;
  for (let i = 0; i < 6; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

/**
 * RFC 6238, with the widely supported authenticator profile: HMAC-SHA1,
 * six digits, 30 seconds, at most one adjacent time step in either direction.
 * The caller must rate-limit before checking and atomically consume the returned
 * step on the matching factor. A code match alone is not a sign-in proof.
 */
export async function matchTotpStep(
  seed: Uint8Array<ArrayBuffer>,
  code: string,
  now: Date,
  lastAcceptedStep = -1,
): Promise<number | null> {
  const at = now.getTime();
  if (
    seed.byteLength !== seedBytes ||
    !/^[0-9]{6}$/.test(code) ||
    !Number.isSafeInteger(at) ||
    at < 0 ||
    !Number.isSafeInteger(lastAcceptedStep) ||
    lastAcceptedStep < -1
  ) {
    return null;
  }
  const current = Math.floor(at / stepMs);
  const steps = [current, current + 1, current - 1].filter((step) => step >= 0);
  const key = await crypto.subtle.importKey("raw", seed, { name: "HMAC", hash: "SHA-1" }, false, [
    "sign",
  ]);
  const matches = await Promise.all(
    steps.map(async (step) => equalCode(await codeAt(key, step), code)),
  );
  // Prefer the newest match if the truncated code happens to collide.
  let accepted = lastAcceptedStep;
  for (let i = 0; i < steps.length; i++) {
    if (matches[i] && steps[i] > accepted) accepted = steps[i];
  }
  return accepted === lastAcceptedStep ? null : accepted;
}
