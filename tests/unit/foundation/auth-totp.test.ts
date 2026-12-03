import { describe, expect, it } from "vitest";
import { createTotpSeed, matchTotpStep } from "@/worker/lib/auth/totp";

const rfcSeed = new TextEncoder().encode("12345678901234567890");

describe("authenticator time-based codes", () => {
  it("matches the six-digit suffixes of the RFC 6238 SHA-1 fixtures", async () => {
    const known = [
      [59, "287082"],
      [1111111109, "081804"],
      [1111111111, "050471"],
      [1234567890, "005924"],
      [2000000000, "279037"],
      [20000000000, "353130"],
    ] as const;
    for (const [seconds, code] of known) {
      expect(await matchTotpStep(rfcSeed, code, new Date(seconds * 1000))).toBe(
        Math.floor(seconds / 30),
      );
    }
  });

  it("allows one adjacent step but rejects older or already consumed codes", async () => {
    const check = (seconds: number, last = -1) =>
      matchTotpStep(rfcSeed, "287082", new Date(seconds * 1000), last);
    expect(await check(0)).toBe(1);
    expect(await check(61)).toBe(1);
    expect(await check(91)).toBeNull();
    expect(await check(59, 1)).toBeNull();
    expect(await check(59, 3)).toBeNull();
  });

  it("rejects invalid codes, dates and seeds", async () => {
    const now = new Date(59_000);
    await expect(matchTotpStep(rfcSeed, " 287082", now)).resolves.toBeNull();
    await expect(matchTotpStep(new Uint8Array(19), "287082", now)).resolves.toBeNull();
    await expect(matchTotpStep(rfcSeed, "287082", new Date(NaN))).resolves.toBeNull();
    expect(createTotpSeed()).toHaveLength(20);
  });
});
