import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { approvalPayload } from "./release-approval.mjs";

// Run manually by the owner from a terminal. OpenSSL prompts for the
// existing encrypted private-key passphrase; never read it into Node.
const [commit, tag, digest, ...extra] = process.argv.slice(2);
if (extra.length || !commit || !tag || !digest) {
  throw new Error("Usage: node sign-release.mjs <master SHA> <version tag> <SHA-256>");
}
const now = Date.now();
const claim = {
  repository: "SinLess-Games/endless-codex",
  commit,
  tag,
  environment: "production",
  artifactSha256: digest.replace(/^sha256:/, ""),
  nonce: randomBytes(16).toString("hex"),
  issuedAt: now,
  expiresAt: now + 15 * 60 * 1000,
};
const directory = mkdtempSync(join(tmpdir(), "endless-release-approval-"));
try {
  const payload = join(directory, "claim");
  const signature = join(directory, "signature");
  writeFileSync(payload, approvalPayload(claim), { mode: 0o600 });
  const result = spawnSync(
    "openssl",
    [
      "pkeyutl",
      "-sign",
      "-rawin",
      "-inkey",
      join(homedir(), ".config/endless-codex/release/owner-signing.pem"),
      "-in",
      payload,
      "-out",
      signature,
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0) throw new Error("Owner signing not completed.");
  const approval = JSON.stringify({
    claim,
    signature: readFileSync(signature).toString("base64url"),
  });
  // The privileged operator session writes the signed envelope to the controller.
  // It is not a production token or a signing key. No secret value is printed.
  const put = spawnSync(
    "corepack",
    [
      "pnpm",
      "exec",
      "wrangler",
      "secret",
      "put",
      "OWNER_RELEASE_APPROVAL",
      "--config",
      "infrastructure/release-controller/wrangler.json",
    ],
    { input: approval, stdio: ["pipe", "inherit", "inherit"] },
  );
  if (put.status !== 0) throw new Error("Signed approval submission failed.");
} finally {
  rmSync(directory, { recursive: true, force: true });
}
