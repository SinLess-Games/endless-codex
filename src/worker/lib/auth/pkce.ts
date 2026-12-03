const verifierPattern = /^[A-Za-z0-9._~-]{43,128}$/;
export const s256PkceChallengePattern = /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/;

const encoder = new TextEncoder();
function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

/** RFC 7636. There is intentionally no plain-method fallback. */
export async function s256PkceChallenge(verifier: string) {
  if (!verifierPattern.test(verifier)) return null;
  return base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(verifier))));
}

export async function createPkcePair() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = await s256PkceChallenge(verifier);
  if (!challenge) throw new Error("Unable to generate PKCE challenge");
  return { verifier, challenge, method: "S256" } as const;
}

export async function verifyPkceChallenge(verifier: string, challenge: string) {
  if (!s256PkceChallengePattern.test(challenge)) return false;
  const actual = await s256PkceChallenge(verifier);
  if (!actual) return false;
  let difference = 0;
  for (let i = 0; i < 43; i++) difference |= actual.charCodeAt(i) ^ challenge.charCodeAt(i);
  return difference === 0;
}
