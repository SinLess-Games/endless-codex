// Read-only local preparation check. Never prints credentials or deploys.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";

let blocked = false;
function check(label, ok) {
  console.log((ok ? "PASS: " : "BLOCKED: ") + label);
  if (!ok) blocked = true;
}

function privateEnv(file) {
  try {
    const stat = lstatSync(file);
    if (!stat.isFile() || (stat.mode & 0o077) !== 0) throw new Error();
    execFileSync("git", ["check-ignore", "-q", "--", file], { stdio: "ignore" });
    const tracked = execFileSync("git", ["ls-files", "--", file], { encoding: "utf8" });
    if (tracked.trim()) throw new Error();
    check(file + " is private and untracked", true);
    return parseEnv(readFileSync(file, "utf8"));
  } catch {
    check(file + " must be a private, ignored, untracked regular file", false);
    return {};
  }
}

const dev = privateEnv(".dev.vars");
const prod = privateEnv(".env.production.secrets");
const frontend = privateEnv(".env.production.local");
const devFrontend = privateEnv(".env");
const expectedSecrets = [
  "GRAFANA_OTLP_ENDPOINT",
  "GRAFANA_OTLP_INSTANCE_ID",
  "GRAFANA_OTLP_TOKEN",
  "OTLP_INGEST_TOKEN",
];
check(
  "Production secret names match the allowed Worker contract",
  Object.keys(prod).sort().join(",") === expectedSecrets.sort().join(","),
);
check(
  "Production Grafana gateway and instance match the verified shared stack",
  /^https:\/\/otlp-gateway-[a-z0-9-]+\.grafana\.net\/otlp\/?$/.test(
    prod.GRAFANA_OTLP_ENDPOINT ?? "",
  ) &&
    /^\d{1,32}$/.test(prod.GRAFANA_OTLP_INSTANCE_ID ?? "") &&
    prod.GRAFANA_OTLP_ENDPOINT === dev.GRAFANA_OTLP_ENDPOINT &&
    prod.GRAFANA_OTLP_INSTANCE_ID === dev.GRAFANA_OTLP_INSTANCE_ID,
);
check(
  "Separate production collector bearer credential",
  /^[A-Za-z0-9_-]{32,256}$/.test(prod.OTLP_INGEST_TOKEN ?? "") &&
    prod.OTLP_INGEST_TOKEN !== dev.OTLP_INGEST_TOKEN,
);
check(
  "Separate production Grafana token present (format only, not scope or validity)",
  /^[!-~]{1,4096}$/.test(prod.GRAFANA_OTLP_TOKEN ?? "") &&
    prod.GRAFANA_OTLP_TOKEN !== dev.GRAFANA_OTLP_TOKEN,
);
check(
  "Frontend configuration contains only approved public fields",
  [frontend, devFrontend].every((env) =>
    Object.keys(env).every((key) =>
      ["VITE_FARO_ENABLED", "VITE_FARO_URL", "VITE_FARO_ENVIRONMENT"].includes(key),
    ),
  ),
);
check(
  "Production Faro stays disabled until authorized",
  frontend.VITE_FARO_ENABLED === "false" &&
    frontend.VITE_FARO_ENVIRONMENT === "production" &&
    /^https:\/\/faro-collector-[a-z0-9-]+\.grafana\.net\/collect\/[A-Za-z0-9_-]+$/.test(
      frontend.VITE_FARO_URL ?? "",
    ) &&
    frontend.VITE_FARO_URL !== devFrontend.VITE_FARO_URL,
);

try {
  const config = JSON.parse(readFileSync("dist/endless_codex/wrangler.json", "utf8"));
  check(
    "Built Worker targets endless-codex.com and has both queue settings",
    config.name === "endless-codex" &&
      config.workers_dev === false &&
      config.routes?.some(
        (route) => route.pattern === "endless-codex.com" && route.custom_domain,
      ) &&
      config.queues?.producers?.some(
        (item) => item.binding === "OTLP_QUEUE" && item.queue === "endless-codex-otlp",
      ) &&
      config.queues?.consumers?.some(
        (item) =>
          item.queue === "endless-codex-otlp" &&
          item.dead_letter_queue === "endless-codex-otlp-dlq",
      ),
  );
  check(
    "Built Worker has no enabled external telemetry or native traces",
    [
      "OTLP_QUEUE_ENABLED",
      "OTLP_METRICS_ENABLED",
      "OTLP_LOGS_ENABLED",
      "OTLP_TRACES_ENABLED",
      "OTLP_REQUEST_MEASUREMENTS_ENABLED",
    ].every((key) => config.vars?.[key] === undefined || config.vars[key] === "false") &&
      config.observability?.traces?.enabled === false &&
      !config.observability?.logs?.destinations?.length &&
      !config.observability?.traces?.destinations?.length,
  );
  const sensitive = [dev, prod].flatMap((env) =>
    Object.entries(env)
      .filter(([key, value]) => /TOKEN|PASSWORD/.test(key) && value.length >= 16)
      .map(([, value]) => value),
  );
  const assets = resolve("dist/client");
  const files = readdirSync(assets, { recursive: true, withFileTypes: true }).filter((entry) =>
    entry.isFile(),
  );
  check(
    "Built client contains none of the known local credential strings",
    files.length > 0 &&
      files.every((entry) => {
        const bytes = readFileSync(resolve(entry.parentPath, entry.name));
        return sensitive.every((value) => !bytes.includes(value));
      }),
  );
} catch {
  check("Production build exists and can be checked", false);
}

console.log(
  "Local preflight only: hosted bindings, token scopes, quotas, retention and live delivery require separate verification.",
);
process.exitCode = blocked ? 1 : 0;
