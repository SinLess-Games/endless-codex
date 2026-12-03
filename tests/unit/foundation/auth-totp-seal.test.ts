import { describe, expect, it } from "vitest";
import { sealTotpSeed, unsealTotpSeed } from "@/worker/lib/auth/totp-seal";

const context = { userId: "account", factorId: "factor", keyVersion: 1 };
const seed = new Uint8Array(20).fill(37);
const makeKey = (length = 256) =>
  crypto.subtle.generateKey({ name: "AES-GCM", length }, false, ["encrypt", "decrypt"]);

describe("authenticator seed encryption", () => {
  it("uses distinct nonces and can decrypt only the correct factor envelope", async () => {
    const key = await makeKey();
    const first = await sealTotpSeed(key, context, seed);
    const second = await sealTotpSeed(key, context, seed);
    expect(first.subarray(0, 12)).not.toEqual(second.subarray(0, 12));
    await expect(unsealTotpSeed(key, context, first)).resolves.toEqual(seed);
    await expect(unsealTotpSeed(key, context, second)).resolves.toEqual(seed);
    for (const wrong of [
      { ...context, userId: "another account" },
      { ...context, factorId: "another factor" },
      { ...context, keyVersion: 2 },
    ]) {
      await expect(unsealTotpSeed(key, wrong, first)).rejects.toThrow();
    }
    await expect(unsealTotpSeed(await makeKey(), context, first)).rejects.toThrow();
    first[40] ^= 1;
    await expect(unsealTotpSeed(key, context, first)).rejects.toThrow();
  });

  it("rejects malformed input without accepting a weaker key", async () => {
    const key = await makeKey();
    await expect(sealTotpSeed(key, context, new Uint8Array(10))).rejects.toThrow();
    await expect(unsealTotpSeed(key, context, new Uint8Array(10))).rejects.toThrow();
    await expect(sealTotpSeed(await makeKey(128), context, seed)).rejects.toThrow();
    await expect(sealTotpSeed(key, { ...context, keyVersion: 0 }, seed)).rejects.toThrow();
  });
});
