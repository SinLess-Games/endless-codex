const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const issuer = "Endless Codex";

/**
 * Formats an authenticator app setup with interoperable RFC 6238 defaults
 * and the commonly supported otpauth URI. Both outputs contain the raw seed:
 * render supported QR codes locally; never log or send them to a QR service.
 */
export function encodeAuthenticatorSetup(seed: Uint8Array, verifiedAccountLabel: string) {
  if (
    seed.byteLength !== 20 ||
    !verifiedAccountLabel ||
    verifiedAccountLabel.length > 254 ||
    verifiedAccountLabel !== verifiedAccountLabel.trim() ||
    /[:\p{Cc}\p{Cf}]/u.test(verifiedAccountLabel)
  )
    throw new TypeError("Invalid authenticator setup");

  // A 20-byte secret has 160 bits, exactly 32 unpadded Base32 characters.
  let outstanding = 0;
  let bits = 0;
  let manualKey = "";
  for (const byte of seed) {
    outstanding = (outstanding << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      manualKey += alphabet[(outstanding >>> bits) & 31];
    }
    outstanding &= (1 << bits) - 1;
  }
  const originLabel = encodeURIComponent(issuer);
  const accountLabel = encodeURIComponent(verifiedAccountLabel);
  const uri =
    "otpauth://totp/" +
    originLabel +
    ":" +
    accountLabel +
    "?secret=" +
    manualKey +
    "&issuer=" +
    originLabel +
    "&algorithm=SHA1&digits=6&period=30";
  return { uri, manualKey, issuer, algorithm: "SHA1", digits: 6, period: 30 } as const;
}
