import { describe, expect, it } from "vitest";
import {
  inspectPasskeyRegistration,
  newPasskeyChallenge,
  validatePasskeyTarget,
  verifyPasskeyAssertion,
} from "@/worker/lib/auth/passkeys";

describe("passkey ceremony boundaries", () => {
  const target = { origin: "https://endless-codex.com", rpId: "endless-codex.com" };

  it("requires the exact relying-party host and an origin without paths or user info", () => {
    expect(validatePasskeyTarget(target)).toBe(true);
    expect(validatePasskeyTarget({ ...target, origin: "https://another.example.test" })).toBe(
      false,
    );
    expect(validatePasskeyTarget({ ...target, origin: target.origin + "/login" })).toBe(false);
    expect(validatePasskeyTarget({ ...target, origin: "http://endless-codex.com" })).toBe(false);
    expect(validatePasskeyTarget({ origin: "http://localhost:42100", rpId: "localhost" })).toBe(
      true,
    );
  });

  it("creates fresh canonical challenges and rejects incomplete credential data", async () => {
    const challenge = newPasskeyChallenge();
    expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(challenge).not.toBe(newPasskeyChallenge());
    const expected = { ...target, challenge };
    await expect(
      inspectPasskeyRegistration({ id: "synthetic" }, expected, {
        handle: "synthetic-handle",
        label: "Synthetic account",
      }),
    ).resolves.toBeNull();
    await expect(
      verifyPasskeyAssertion({ id: "synthetic" }, expected, {
        handle: "synthetic-handle",
        counter: 1,
        credential: { id: "synthetic", publicKey: "invalid", algorithm: "ES256", transports: [] },
      }),
    ).resolves.toBeNull();
  });
});
