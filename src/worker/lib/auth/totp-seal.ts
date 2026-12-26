const nonceLength = 12;
const seedLength = 20;
const tagLength = 128;
const envelopeLength = nonceLength + seedLength + tagLength / 8;
const encoder = new TextEncoder();

type FactorContext = { userId: string; factorId: string; keyVersion: number };

function parameters(key: CryptoKey, context: FactorContext, iv: Uint8Array<ArrayBuffer>) {
  if (
    key.algorithm.name !== "AES-GCM" ||
    (key.algorithm as AesKeyAlgorithm).length !== 256 ||
    key.extractable ||
    !context.userId ||
    context.userId.length > 128 ||
    !context.factorId ||
    context.factorId.length > 128 ||
    !Number.isSafeInteger(context.keyVersion) ||
    context.keyVersion < 1
  ) {
    throw new TypeError("Invalid authenticator encryption context");
  }
  const additionalData = encoder.encode(
    JSON.stringify(["endless-codex/totp/v1", context.userId, context.factorId, context.keyVersion]),
  );
  return { name: "AES-GCM", iv, additionalData, tagLength };
}

/** The caller supplies an environment-owned, nonextractable AES-256-GCM key
 * and stores the associated key version alongside the sealed factor. */
export async function sealTotpSeed(
  key: CryptoKey,
  context: FactorContext,
  seed: Uint8Array<ArrayBuffer>,
) {
  if (seed.byteLength !== seedLength) throw new RangeError("Invalid authenticator seed");
  const iv = crypto.getRandomValues(new Uint8Array(nonceLength));
  const sealed = await crypto.subtle.encrypt(parameters(key, context, iv), key, seed);
  const packed = new Uint8Array(envelopeLength);
  packed.set(iv);
  packed.set(new Uint8Array(sealed), nonceLength);
  return packed;
}

export async function unsealTotpSeed(
  key: CryptoKey,
  context: FactorContext,
  envelope: Uint8Array<ArrayBuffer>,
) {
  if (envelope.byteLength !== envelopeLength) throw new RangeError("Invalid authenticator data");
  const iv = envelope.subarray(0, nonceLength);
  const sealed = envelope.subarray(nonceLength);
  return new Uint8Array(await crypto.subtle.decrypt(parameters(key, context, iv), key, sealed));
}

export function encodeTotpEnvelope(bytes: Uint8Array): string {
  if (bytes.byteLength !== envelopeLength) throw new RangeError("Invalid authenticator data");
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function decodeTotpEnvelope(value: string) {
  if (!/^[0-9a-f]{96}$/.test(value)) throw new Error("Invalid authenticator envelope");
  return Uint8Array.from({ length: envelopeLength }, (_, i) =>
    Number.parseInt(value.slice(i * 2, i * 2 + 2), 16),
  );
}
