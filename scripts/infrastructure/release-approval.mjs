import { createPublicKey, verify } from "node:crypto";

// This verifier is intended for a separately administered release controller.
// Calling it in a mutable GitHub workflow is NOT a production security boundary.
const keys = [
  "repository",
  "commit",
  "tag",
  "environment",
  "artifactSha256",
  "nonce",
  "issuedAt",
  "expiresAt",
];
const commitPattern = /^[0-9a-f]{40}$/;
const digestPattern = /^[0-9a-f]{64}$/;
const noncePattern = /^[0-9a-f]{32}$/;
const maxAgeMs = 15 * 60 * 1000;

function validClaim(claim) {
  if (!claim || typeof claim !== "object" || Array.isArray(claim)) return false;
  if (Object.keys(claim).length !== keys.length || !keys.every((k) => Object.hasOwn(claim, k)))
    return false;
  return (
    claim.repository === "SinLess-Games/endless-codex" &&
    commitPattern.test(claim.commit) &&
    digestPattern.test(claim.artifactSha256) &&
    noncePattern.test(claim.nonce) &&
    claim.environment === "production" &&
    typeof claim.tag === "string" &&
    /^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?![\s\S])/.test(claim.tag) &&
    Number.isSafeInteger(claim.issuedAt) &&
    Number.isSafeInteger(claim.expiresAt) &&
    claim.issuedAt > 0 &&
    claim.expiresAt > claim.issuedAt &&
    claim.expiresAt - claim.issuedAt <= maxAgeMs &&
    ["commit", "artifactSha256", "nonce"].every((k) => typeof claim[k] === "string")
  );
}

export function approvalPayload(claim) {
  if (!validClaim(claim)) throw new Error("Invalid production approval claim.");
  return Buffer.from(
    JSON.stringify(["endless-codex/release-approval/v1", ...keys.map((k) => claim[k])]),
  );
}

// The expected commit, tag and SHA-256 must come from independently verified
// source and artifact bytes, not a claim or caller-supplied workflow variable.
// consumeNonce must atomically and durably insert into controller-owned state.
// A successful call consumes the authorization once; resume only from a
// separate durable rollout record, not by consuming the same approval again.
export async function authorizeRelease({
  claim,
  signature,
  trustedPublicKey,
  expected,
  now,
  consumeNonce,
}) {
  if (
    !validClaim(claim) ||
    !Number.isSafeInteger(now) ||
    now < claim.issuedAt ||
    now >= claim.expiresAt
  )
    throw new Error("Invalid or expired production approval.");
  for (const key of ["repository", "commit", "tag", "environment", "artifactSha256"]) {
    if (claim[key] !== expected?.[key])
      throw new Error("Approval does not match verified release.");
  }
  if (typeof signature !== "string" || !/^[A-Za-z0-9_-]{86}$/.test(signature))
    throw new Error("Invalid owner signature.");
  const key = createPublicKey(trustedPublicKey);
  if (
    key.asymmetricKeyType !== "ed25519" ||
    !verify(null, approvalPayload(claim), key, Buffer.from(signature, "base64url"))
  )
    throw new Error("Invalid owner signature.");
  if (
    typeof consumeNonce !== "function" ||
    (await consumeNonce(claim.nonce, claim.expiresAt)) !== true
  )
    throw new Error("Approval already used or replay ledger unavailable.");
  return Object.freeze({
    commit: claim.commit,
    tag: claim.tag,
    artifactSha256: claim.artifactSha256,
  });
}
