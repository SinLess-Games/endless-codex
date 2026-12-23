import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import process from "node:process";

const targets = ["dev", "prod"].flatMap((environment) =>
  ["cloudflare", "grafana"].map((provider) => ({ environment, provider })),
);

// Only report target identity and exit status. Terraform output may contain
// sensitive state and must never be sent to Discord or stored as an artifact.
export function checkDrift(run = spawnSync) {
  return targets.map(({ environment, provider }) => {
    const args = [
      fileURLToPath(new URL("./terraform.mjs", import.meta.url)),
      environment,
      ...(provider === "grafana" ? ["grafana"] : []),
      "plan",
      "-refresh-only",
      "-detailed-exitcode",
      "-input=false",
      "-lock-timeout=30s",
      "-no-color",
    ];
    const result = run(process.execPath, args, {
      stdio: ["ignore", "ignore", "ignore"],
      timeout: 180_000,
    });
    const status =
      result.error || result.signal
        ? "unverified"
        : result.status === 0
          ? "clean"
          : result.status === 2
            ? "drift"
            : "unverified";
    return { environment, provider, status };
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2) {
    console.error("No arguments accepted; drift is read-only.");
    process.exitCode = 1;
  } else {
    const checks = checkDrift();
    console.log(JSON.stringify({ checkedAt: new Date().toISOString(), checks }));
    process.exitCode = checks.some(({ status }) => status === "unverified")
      ? 1
      : checks.some(({ status }) => status === "drift")
        ? 2
        : 0;
  }
}
