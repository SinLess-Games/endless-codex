import { describe, expect, it } from "vitest";
import { createPkcePair, s256PkceChallenge, verifyPkceChallenge } from "@/worker/lib/auth/pkce";

describe("native authentication PKCE", () => {
  const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
  const challenge = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";

  it("matches the RFC 7636 S256 test vector", async () => {
    await expect(s256PkceChallenge(verifier)).resolves.toBe(challenge);
    await expect(verifyPkceChallenge(verifier, challenge)).resolves.toBe(true);
    await expect(verifyPkceChallenge(verifier, verifier)).resolves.toBe(false);
  });

  it("rejects malformed verifiers and challenges", async () => {
    for (const bad of [verifier.slice(1), verifier + " ", "a".repeat(129), "ß".repeat(43)]) {
      await expect(s256PkceChallenge(bad)).resolves.toBeNull();
    }
    await expect(verifyPkceChallenge(verifier, challenge + "=")).resolves.toBe(false);
    await expect(verifyPkceChallenge(verifier, challenge.slice(0, -1) + "N")).resolves.toBe(false);
  });

  it("creates fresh verifier/challenge pairs that cannot be interchanged", async () => {
    const first = await createPkcePair();
    const second = await createPkcePair();
    expect(first.method).toBe("S256");
    expect(first.verifier).not.toBe(second.verifier);
    await expect(verifyPkceChallenge(first.verifier, first.challenge)).resolves.toBe(true);
    await expect(verifyPkceChallenge(second.verifier, first.challenge)).resolves.toBe(false);
  });
});
