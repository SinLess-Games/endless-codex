import { describe, expect, it, vi } from "vitest";
import {
  inspectPasskeyRegistration,
  verifyPasskeyAssertion,
  validatePasskeyTarget,
} from "@/worker/lib/auth/passkeys";
const mocks = vi.hoisted(() => ({
  client: vi.fn(),
  authenticator: vi.fn(),
  registration: vi.fn(),
  authentication: vi.fn(),
  parseKey: vi.fn(),
}));
vi.mock("@passwordless-id/webauthn", () => ({
  parsers: { parseClient: mocks.client, parseAuthenticator: mocks.authenticator },
  server: {
    verifyRegistration: mocks.registration,
    verifyAuthentication: mocks.authentication,
    parseCryptoKey: mocks.parseKey,
  },
}));
const expected = {
  origin: "https://endless-codex.com",
  rpId: "endless-codex.com",
  challenge: "A".repeat(43),
};
const credential = {
  id: "credential",
  publicKey: "synthetic",
  algorithm: "ES256" as const,
  transports: [],
};
const enrolled = { handle: "user", counter: 1, credential };
const account = { handle: "user", label: "Synthetic" };
const reg = {
  id: "credential",
  rawId: "credential",
  type: "public-key",
  response: {
    attestationObject: "x",
    authenticatorData: "x",
    clientDataJSON: "x",
    publicKey: "x",
    publicKeyAlgorithm: -7,
    transports: [],
  },
};
const assertion = {
  id: "credential",
  rawId: "credential",
  type: "public-key",
  response: { authenticatorData: "x", clientDataJSON: "x", signature: "x", userHandle: "user" },
};
function reset() {
  vi.resetAllMocks();
  mocks.client.mockReturnValue({ origin: expected.origin, challenge: expected.challenge });
  mocks.authenticator.mockReturnValue({
    flags: { userPresent: true, userVerified: true, attestedData: true },
  });
  mocks.registration.mockResolvedValue({ credential, authenticator: { counter: 2 } });
  mocks.parseKey.mockResolvedValue({});
  mocks.authentication.mockResolvedValue({ userVerified: true, userId: "user", counter: 2 });
}
describe("passkey provider verification boundaries (synthetic fixtures)", () => {
  it("rejects invalid origin strings, mismatched registration IDs and untrusted client context", async () => {
    reset();
    expect(validatePasskeyTarget({ origin: "not a URL", rpId: "x" })).toBe(false);
    expect(
      await inspectPasskeyRegistration({ ...reg, rawId: "other" }, expected, account),
    ).toBeNull();
    for (const client of [
      { origin: "https://other.test" },
      { challenge: "B".repeat(43) },
      { crossOrigin: true },
      { topOrigin: "https://other.test" },
    ]) {
      mocks.client.mockReturnValue({ ...expected, ...client });
      expect(await inspectPasskeyRegistration(reg, expected, account)).toBeNull();
      expect(await verifyPasskeyAssertion(assertion, expected, enrolled)).toBeNull();
    }
    mocks.client.mockReturnValue(expected);
    expect(
      await inspectPasskeyRegistration(reg, { ...expected, challenge: "bad" }, account),
    ).toBeNull();
    expect(
      await inspectPasskeyRegistration(reg, { ...expected, origin: "invalid" }, account),
    ).toBeNull();
    expect(mocks.registration).not.toHaveBeenCalled();
  });
  it("requires all authenticator flags before registration and fails on verifier exceptions", async () => {
    reset();
    for (const flag of ["userPresent", "userVerified", "attestedData"]) {
      mocks.authenticator.mockReturnValue({
        flags: { userPresent: true, userVerified: true, attestedData: true, [flag]: false },
      });
      expect(await inspectPasskeyRegistration(reg, expected, account)).toBeNull();
    }
    reset();
    expect(await inspectPasskeyRegistration(reg, expected, account)).toEqual({
      credential,
      counter: 2,
    });
    expect(mocks.parseKey).toHaveBeenCalledWith("ES256", "synthetic");
    mocks.registration.mockRejectedValueOnce(new Error("private"));
    expect(await inspectPasskeyRegistration(reg, expected, account)).toBeNull();
    mocks.parseKey.mockRejectedValueOnce(new Error("invalid key"));
    expect(await inspectPasskeyRegistration(reg, expected, account)).toBeNull();
  });
  it("requires the exact enrolled identity, user verification and a successful provider assertion", async () => {
    reset();
    for (const input of [
      { ...assertion, rawId: "different" },
      { ...assertion, id: "other", rawId: "other" },
      { ...assertion, response: { ...assertion.response, userHandle: "other" } },
    ])
      expect(await verifyPasskeyAssertion(input, expected, enrolled)).toBeNull();
    expect(mocks.authentication).not.toHaveBeenCalled();
    expect(await verifyPasskeyAssertion(assertion, expected, enrolled)).toEqual({ counter: 2 });
    mocks.authentication.mockResolvedValueOnce({ userVerified: false, userId: "user", counter: 2 });
    expect(await verifyPasskeyAssertion(assertion, expected, enrolled)).toBeNull();
    mocks.authentication.mockResolvedValueOnce({ userVerified: true, userId: "other", counter: 2 });
    expect(await verifyPasskeyAssertion(assertion, expected, enrolled)).toBeNull();
    mocks.authentication.mockRejectedValueOnce(new Error("private"));
    expect(await verifyPasskeyAssertion(assertion, expected, enrolled)).toBeNull();
  });
});
