import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import assert from "node:assert/strict";
import { approvalPayload, authorizeRelease } from "./release-approval.mjs";

const now = 1_800_000_000_000;
const key = generateKeyPairSync("ed25519");
const other = generateKeyPairSync("ed25519");
const claim = {
  repository: "SinLess-Games/endless-codex",
  commit: "a".repeat(40),
  tag: "v0.2.0",
  environment: "production",
  artifactSha256: "b".repeat(64),
  nonce: "c".repeat(32),
  issuedAt: now - 1000,
  expiresAt: now + 60_000,
};
const signature = sign(null, approvalPayload(claim), key.privateKey).toString("base64url");
const input = () => ({
  claim,
  signature,
  trustedPublicKey: key.publicKey.export({ type: "spki", format: "pem" }),
  expected: { ...claim },
  now,
  consumeNonce: async () => true,
});

test("owner approval is scoped to exact source and artifact, and can be consumed once", async () => {
  const used = new Set();
  const req = {
    ...input(),
    consumeNonce: async (nonce) => {
      if (used.has(nonce)) return false;
      used.add(nonce);
      return true;
    },
  };
  assert.deepEqual(await authorizeRelease(req), {
    commit: claim.commit,
    tag: claim.tag,
    artifactSha256: claim.artifactSha256,
  });
  await assert.rejects(authorizeRelease(req), /already used/);
});

test("rejects tampering, wrong signer, expired or future timestamps, and wrong environment", async () => {
  const variants = [
    { claim: { ...claim, artifactSha256: "d".repeat(64) } },
    { expected: { ...claim, commit: "d".repeat(40) } },
    { trustedPublicKey: other.publicKey.export({ type: "spki", format: "pem" }) },
    { now: claim.expiresAt },
    { now: claim.issuedAt - 1 },
    { claim: { ...claim, environment: "development" } },
    { claim: { ...claim, tag: "v0.2.0-dev.1" } },
    { claim: { ...claim, expiresAt: now + 3600_000 } },
    { signature: "x".repeat(86) },
    { consumeNonce: async () => false },
  ];
  for (const variant of variants)
    await assert.rejects(authorizeRelease({ ...input(), ...variant }));
});
