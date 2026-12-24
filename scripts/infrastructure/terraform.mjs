import { spawnSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const credentialNames = [
  "CLOUDFLARE_API_TOKEN",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "GRAFANA_URL",
  "GRAFANA_AUTH",
];

export function terraformEnvironment(target, contents, inherited, provider = "all") {
  if (target !== "dev" && target !== "prod") {
    throw new Error("Choose dev or prod explicitly.");
  }
  if (!["all", "cloudflare", "grafana"].includes(provider))
    throw new Error("Invalid provider selection.");
  const required = credentialNames.filter(
    (key) =>
      provider === "all" ||
      key.startsWith("AWS_") ||
      (provider === "cloudflare" ? key === "CLOUDFLARE_API_TOKEN" : key.startsWith("GRAFANA_")),
  );
  const values = parseEnv(contents);
  const prefix = target.toUpperCase() + "_";
  const missing = required.filter((key) => !values[prefix + key]?.trim());
  if (missing.length) {
    throw new Error(
      "Missing infrastructure credentials: " + missing.map((key) => prefix + key).join(", "),
    );
  }
  // Do not inherit credentials from the other environment or Terraform debug flags.
  const env = Object.fromEntries(
    Object.entries(inherited).filter(
      ([key]) =>
        !/^(?:AWS_|CLOUDFLARE_|GRAFANA_|TF_VAR_|TF_LOG|TF_CLI_ARGS|TF_WORKSPACE|TF_DATA_DIR|TF_REATTACH_PROVIDERS|VITE_|DEV_|PROD_)/.test(
          key,
        ),
    ),
  );
  for (const key of required) env[key] = values[prefix + key];
  env.TF_IN_AUTOMATION = "1";
  return env;
}

function main() {
  const [target, ...requestedArgs] = process.argv.slice(2);
  const grafana = requestedArgs[0] === "grafana";
  const args = grafana ? requestedArgs.slice(1) : requestedArgs;
  if (!["dev", "prod"].includes(target) || args.length === 0) {
    throw new Error(
      "Usage: node scripts/infrastructure/terraform.mjs dev|prod [grafana] check|<terraform command>",
    );
  }
  if (args.some((arg) => arg.startsWith("-chdir"))) {
    throw new Error("The environment directory is selected by the launcher.");
  }
  const root = fileURLToPath(new URL("../../infrastructure/", import.meta.url));
  const credentials = resolve(root, ".env");
  if ((statSync(credentials).mode & 0o077) !== 0) {
    throw new Error("Restrict infrastructure/.env permissions to its owner (chmod 600).");
  }
  const env = terraformEnvironment(
    target,
    readFileSync(credentials, "utf8"),
    process.env,
    grafana ? "grafana" : "cloudflare",
  );
  if (args.length === 1 && args[0] === "check") {
    process.stdout.write(
      "Required credential names are populated for " + target + "; authentication not tested.\n",
    );
    return;
  }
  const directory = resolve(root, "environments", target, ...(grafana ? ["grafana"] : []));
  const result = spawnSync("terraform", ["-chdir=" + directory, ...args], {
    env,
    stdio: "inherit",
  });
  if (result.error) throw new Error("Unable to launch Terraform.");
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    process.stderr.write(
      (error instanceof Error ? error.message : "Terraform launcher failed.") + "\n",
    );
    process.exitCode = 1;
  }
}
