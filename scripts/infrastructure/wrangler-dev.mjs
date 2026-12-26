import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import { unstable_readConfig } from "wrangler";

const root = fileURLToPath(new URL("../../", import.meta.url));
const path = (file) => new URL(file, new URL("../../", import.meta.url));
const config = "dist/endless_codex/wrangler.json";
const [action, ...extra] = process.argv.slice(2);
const production = action === "migrate-prod" || action === "migrations-prod";
const applyProd = action === "migrate-prod";
const validArgs = applyProd
  ? extra.length === 1 && extra[0] === "--confirm-prod"
  : extra.length === 0;
if (
  !validArgs ||
  ![
    "whoami",
    "dry-run",
    "deployments",
    "migrate",
    "migrations",
    "migrate-prod",
    "migrations-prod",
  ].includes(action)
) {
  console.error("Production apply requires: pnpm db:migrate:prod --confirm-prod");
  process.exit(2);
}
const keys = parseEnv(readFileSync(path("infrastructure/.env"), "utf8"));
const key = production ? "PROD_CLOUDFLARE_API_TOKEN" : "DEV_CLOUDFLARE_API_TOKEN";
const token = keys[key];
if (typeof token !== "string" || !/^[A-Za-z0-9_-]{20,250}$/.test(token)) {
  throw new Error(key + " is missing or malformed.");
}
const migration = production || action === "migrate" || action === "migrations";
if (migration) {
  const sourcePath = fileURLToPath(path("wrangler.json"));
  const dev = unstable_readConfig({ config: sourcePath, env: "dev" });
  const prod = unstable_readConfig({ config: sourcePath });
  const [devDb] = dev.d1_databases ?? [];
  const [prodDb] = prod.d1_databases ?? [];
  if (
    dev.name !== "endless-codex-dev" ||
    dev.vars?.APP_ENV !== "development" ||
    prod.name !== "endless-codex" ||
    prod.vars?.APP_ENV === "development" ||
    dev.d1_databases?.length !== 1 ||
    prod.d1_databases?.length !== 1 ||
    devDb?.binding !== "DB" ||
    prodDb?.binding !== "DB" ||
    devDb.database_name !== "endless-codex-dev" ||
    prodDb.database_name !== "endless-codex" ||
    !devDb.database_id ||
    !prodDb.database_id ||
    devDb.database_id === prodDb.database_id
  ) {
    throw new Error("Development and production database isolation could not be verified.");
  }
} else if (action !== "whoami") {
  const settings = JSON.parse(readFileSync(path(config), "utf8"));
  const [route] = settings.routes ?? [];
  const [database] = settings.d1_databases ?? [];
  if (
    settings.name !== "endless-codex-dev" ||
    settings.vars?.APP_ENV !== "development" ||
    settings.workers_dev !== false ||
    route?.pattern !== "dev.endless-codex.com" ||
    route.custom_domain !== true ||
    settings.routes.length !== 1 ||
    database?.database_name !== "endless-codex-dev" ||
    settings.d1_databases.length !== 1
  ) {
    throw new Error("Build and verify the development Worker with CLOUDFLARE_ENV=dev first.");
  }
}

const commands = {
  whoami: ["whoami"],
  "dry-run": ["deploy", "--dry-run", "--config", config],
  deployments: ["deployments", "list", "--config", config],
  migrate: [
    "d1",
    "migrations",
    "apply",
    "DB",
    "--config",
    "wrangler.json",
    "--env",
    "dev",
    "--remote",
  ],
  migrations: [
    "d1",
    "migrations",
    "list",
    "DB",
    "--config",
    "wrangler.json",
    "--env",
    "dev",
    "--remote",
  ],
  "migrate-prod": ["d1", "migrations", "apply", "DB", "--config", "wrangler.json", "--remote"],
  "migrations-prod": ["d1", "migrations", "list", "DB", "--config", "wrangler.json", "--remote"],
};
const result = spawnSync("pnpm", ["exec", "wrangler", ...commands[action]], {
  cwd: root,
  env: { ...process.env, CLOUDFLARE_API_TOKEN: token },
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
