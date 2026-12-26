import { describe, expect, it } from "vitest";
import { encodeAuthenticatorSetup } from "@/worker/lib/auth/totp-provisioning";
import { matchTotpStep } from "@/worker/lib/auth/totp";

describe("authenticator setup interoperability", () => {
  const seed = new TextEncoder().encode("12345678901234567890");

  it("uses unpadded Base32 and the common six-digit, 30-second defaults", async () => {
    const setup = encodeAuthenticatorSetup(seed, "player+test@example.test");
    expect(setup.manualKey).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(setup.uri).toBe(
      "otpauth://totp/Endless%20Codex:player%2Btest%40example.test?secret=" +
        setup.manualKey +
        "&issuer=Endless%20Codex&algorithm=SHA1&digits=6&period=30",
    );
    expect(setup).toMatchObject({ algorithm: "SHA1", digits: 6, period: 30 });
    await expect(matchTotpStep(seed, "287082", new Date(59000))).resolves.toBe(1);
  });

  it("rejects a malformed seed or ambiguous account label", () => {
    expect(() => encodeAuthenticatorSetup(new Uint8Array(19), "player@example.test")).toThrow();
    expect(() => encodeAuthenticatorSetup(seed, "another:player")).toThrow();
    expect(() => encodeAuthenticatorSetup(seed, "player\n")).toThrow();
  });
});
