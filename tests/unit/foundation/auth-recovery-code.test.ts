import { describe, expect, it } from "vitest";
import { createRecoveryCode, digestRecoveryCode } from "@/worker/lib/auth/recovery-code";

describe("authentication recovery codes", () => {
  it("generates distinct grouped codes and accepts case-insensitive copies", async () => {
    const codes = Array.from({ length: 10 }, createRecoveryCode);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) expect(code).toMatch(/^(?:[0-9A-F]{8}-){3}[0-9A-F]{8}$/);
    const hash = await digestRecoveryCode(codes[0]);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await digestRecoveryCode(codes[0].toLowerCase())).toBe(hash);
  });

  it("rejects malformed codes without normalization beyond letter case", async () => {
    const code = createRecoveryCode();
    expect(await digestRecoveryCode(" " + code)).toBeNull();
    expect(await digestRecoveryCode(code.replaceAll("-", ""))).toBeNull();
    expect(await digestRecoveryCode(code.replace(/[0-9A-F]/, "O"))).toBeNull();
  });
});
