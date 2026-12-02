import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import process from "node:process";

const stable = "(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)";
const tagPattern = new RegExp("^v(" + stable + ")(?:-dev\\.([1-9][0-9]*))?$");

/** Pure release routing; no secrets, commands, or infrastructure access. */
export function releaseTarget({ ref, protectedRef, packageVersion }) {
  if (typeof ref !== "string" || !ref.startsWith("refs/tags/")) {
    throw new Error("Only version tags are eligible for a Worker release.");
  }
  if (protectedRef !== true) {
    throw new Error("The release tag must be protected by GitHub.");
  }
  const tag = ref.slice("refs/tags/".length);
  const match = tagPattern.exec(tag);
  if (!match || match[0] !== tag) {
    throw new Error("Use vMAJOR.MINOR.PATCH or vMAJOR.MINOR.PATCH-dev.N.");
  }
  const [, version, , , , prerelease] = match;
  const development = prerelease !== undefined;
  if (packageVersion !== version && !(development && packageVersion === tag.slice(1))) {
    throw new Error("The release tag does not match the package version.");
  }
  return Object.freeze({
    tag,
    version,
    environment: development ? "development" : "production",
    terraformTarget: development ? "dev" : "prod",
    workerName: development ? "endless-codex-dev" : "endless-codex",
    hostname: development ? "dev.endless-codex.com" : "endless-codex.com",
    requiresProductionApproval: !development,
  });
}

function main() {
  const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  const target = releaseTarget({
    ref: process.env.GITHUB_REF,
    protectedRef: process.env.GITHUB_REF_PROTECTED === "true",
    packageVersion: pkg.version,
  });
  process.stdout.write(JSON.stringify(target) + "\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    process.stderr.write(
      (error instanceof Error ? error.message : "Release selection failed.") + "\n",
    );
    process.exitCode = 1;
  }
}
