import { createOpaqueAuthToken, hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";

export function createRecoveryCode() {
  // 128 independently random bits, formatted for storage by the account owner.
  return createOpaqueAuthToken()
    .slice(0, 32)
    .replace(/(.{8})(?=.)/g, "$1-")
    .toUpperCase();
}

export async function digestRecoveryCode(input: string) {
  if (!/^(?:[0-9a-f]{8}-){3}[0-9a-f]{8}$/i.test(input)) return null;
  return hashOpaqueAuthToken("endless-codex/recovery/v1/" + input.toLowerCase());
}
