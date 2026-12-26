import {
  parsers,
  server,
  type AuthenticationJSON,
  type CredentialInfo,
  type RegistrationJSON,
} from "@passwordless-id/webauthn";
import { z } from "zod";
import { s256PkceChallengePattern } from "@/worker/lib/auth/pkce";

const encoded = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+$/);
const envelope = {
  id: encoded(1400),
  rawId: encoded(1400),
  type: z.literal("public-key"),
};
const registration = z.object({
  ...envelope,
  response: z.object({
    attestationObject: encoded(16_384),
    authenticatorData: encoded(4096),
    clientDataJSON: encoded(4096),
    publicKey: encoded(512),
    publicKeyAlgorithm: z.literal(-7),
    transports: z.array(z.enum(["ble", "hybrid", "internal", "nfc", "usb", "smart-card"])).max(6),
  }),
});
const assertion = z.object({
  ...envelope,
  response: z.object({
    authenticatorData: encoded(4096),
    clientDataJSON: encoded(4096),
    signature: encoded(512),
    userHandle: encoded(86),
  }),
});

export type PasskeyTarget = { origin: string; rpId: string };
type Expected = PasskeyTarget & { challenge: string };

export function validatePasskeyTarget(target: PasskeyTarget) {
  try {
    const origin = new URL(target.origin);
    return (
      origin.origin === target.origin &&
      origin.hostname === target.rpId &&
      (origin.protocol === "https:" ||
        (origin.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(target.rpId)))
    );
  } catch {
    return false;
  }
}

export function newPasskeyChallenge() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function validClientData(value: string, expected: Expected) {
  const client = parsers.parseClient(value);
  return (
    validatePasskeyTarget(expected) &&
    s256PkceChallengePattern.test(expected.challenge) &&
    client.origin === expected.origin &&
    client.challenge === expected.challenge &&
    client.crossOrigin !== true &&
    client.topOrigin === undefined
  );
}

/** Registration metadata is provisional: require a signed assertion with the
 * registered public key before enabling the credential. Never trust the
 * user ID, display name, or account supplied by the browser. */
export async function inspectPasskeyRegistration(
  raw: unknown,
  expected: Expected,
  account: { handle: string; label: string },
) {
  const body = registration.safeParse(raw);
  if (!body.success || body.data.id !== body.data.rawId) return null;
  try {
    const value = body.data;
    if (!validClientData(value.response.clientDataJSON, expected)) return null;
    const flags = parsers.parseAuthenticator(value.response.authenticatorData).flags;
    if (!flags.userPresent || !flags.userVerified || !flags.attestedData) return null;
    const response: RegistrationJSON = {
      ...value,
      user: { id: account.handle, name: account.label, displayName: account.label },
      clientExtensionResults: {},
    };
    const verified = await server.verifyRegistration(response, {
      challenge: expected.challenge,
      origin: expected.origin,
      domain: expected.rpId,
      userVerified: true,
    });
    await server.parseCryptoKey(verified.credential.algorithm, verified.credential.publicKey);
    return { credential: verified.credential, counter: verified.authenticator.counter };
  } catch {
    return null;
  }
}

export async function verifyPasskeyAssertion(
  raw: unknown,
  expected: Expected,
  enrolled: {
    handle: string;
    counter: number;
    credential: CredentialInfo;
  },
) {
  const body = assertion.safeParse(raw);
  if (
    !body.success ||
    body.data.id !== body.data.rawId ||
    body.data.id !== enrolled.credential.id ||
    body.data.response.userHandle !== enrolled.handle
  )
    return null;
  try {
    if (!validClientData(body.data.response.clientDataJSON, expected)) return null;
    const response: AuthenticationJSON = { ...body.data, clientExtensionResults: {} };
    const checked = await server.verifyAuthentication(response, enrolled.credential, {
      challenge: expected.challenge,
      origin: expected.origin,
      domain: expected.rpId,
      userVerified: true,
      counter: enrolled.counter,
    });
    return checked.userVerified && checked.userId === enrolled.handle
      ? { counter: checked.counter }
      : null;
  } catch {
    return null;
  }
}
