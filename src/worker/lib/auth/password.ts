/// <reference types="node" />
import { Buffer } from "node:buffer";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const version = "scrypt-v1";
const settings = { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 } as const;
const bytes = 32;
const passwordEncoding = new TextEncoder();

function prepare(password: string): string | null {
  // Do not trim or silently truncate passwords. Normalize Unicode consistently.
  if (password.length > 1024) return null;
  const normalized = password.normalize("NFC");
  if ([...normalized].length < 15 || passwordEncoding.encode(normalized).length > 1024) {
    return null;
  }
  return normalized;
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, bytes, settings, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/** OWASP's scrypt profile N=2^15, r=8, p=3. Release requires a Worker CPU
 * budget and abuse controls; do not reduce the work factor to fit Free. */
export async function hashPassword(password: string): Promise<string> {
  const normalized = prepare(password);
  if (normalized === null) throw new RangeError("Password does not meet length requirements");
  const salt = randomBytes(16);
  const digest = await derive(normalized, salt);
  return [version, salt.toString("hex"), digest.toString("hex")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const normalized = prepare(password);
  if (normalized === null) return false;
  const [scheme, salt, digest, extra] = stored.split("$");
  if (
    scheme !== version ||
    extra !== undefined ||
    !salt ||
    !digest ||
    !/^[0-9a-f]{32}$/.test(salt) ||
    !/^[0-9a-f]{64}$/.test(digest)
  ) {
    return false;
  }
  return timingSafeEqual(
    await derive(normalized, Buffer.from(salt, "hex")),
    Buffer.from(digest, "hex"),
  );
}
