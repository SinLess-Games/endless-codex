import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "@/worker/lib/auth/password";

describe("phase 4.3 password KDF", () => {
  it("salts each hash and verifies exactly the normalized password", async () => {
    const password = "one fictional passphrase with a cafe\u0301";
    const [first, second] = await Promise.all([hashPassword(password), hashPassword(password)]);
    expect(first).toMatch(/^scrypt-v1\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(first).not.toBe(second);
    await expect(verifyPassword(password.normalize("NFC"), first)).resolves.toBe(true);
    await expect(verifyPassword(password + " ", first)).resolves.toBe(false);
  });

  it("rejects short, oversized, and malformed inputs instead of truncating or weakening them", async () => {
    await expect(hashPassword("too short")).rejects.toThrow(RangeError);
    await expect(hashPassword("é".repeat(513))).rejects.toThrow(RangeError);
    await expect(verifyPassword("long enough password", "unsupported$deadbeef")).resolves.toBe(
      false,
    );
    await expect(
      verifyPassword(
        "long enough password",
        "scrypt-v1$" + "a".repeat(32) + "$" + "b".repeat(64) + "$junk",
      ),
    ).resolves.toBe(false);
  });
});
