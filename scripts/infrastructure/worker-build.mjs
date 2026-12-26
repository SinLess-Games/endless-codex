import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import process from "node:process";

// Reviewed against the existing resource inventory, independently of Vite's
// generated output. No credential values or runtime secret names belong here.
const targets = Object.freeze({
  production: {
    name: "endless-codex",
    targetEnvironment: "",
    hostname: "endless-codex.com",
    database: "5aff6aca-1fd1-4697-bd02-fce806e6bd10",
    kv: "96793619c5bc405aaed064809a928735",
    rateLimits: ["1001", "1002"],
    vars: {},
    mediaBucket: "endless-codex-assets-prod",
    workerFirst: ["/api", "/api/*"],
  },
  development: {
    name: "endless-codex-dev",
    targetEnvironment: "dev",
    hostname: "dev.endless-codex.com",
    database: "6e61d5e3-a4b6-44da-8db0-e3bc963ee595",
    kv: "1a8c0aa853cf497191b826587b704113",
    rateLimits: ["2001", "2002"],
    vars: {
      APP_ENV: "development",
      AUTH_ANDROID_HOSTED_DEV_ENABLED: "true",
      AUTH_NATIVE_HOSTED_SYNC_ENABLED: "true",
      AUTH_NATIVE_HOSTED_CAMPAIGN_SYNC_ENABLED: "true",
    },
    mediaBucket: "endless-codex-assets-dev",
    workerFirst: ["/api", "/api/*", "/.well-known/assetlinks.json"],
  },
});

function equal(actual, expected, field) {
  // Never include unexpected configuration values in error output.
  try {
    assert.deepEqual(actual, expected);
  } catch {
    throw new Error("Worker build mismatch: " + field);
  }
}

export function verifyWorkerBuild(environment, config) {
  if (!Object.hasOwn(targets, environment)) throw new Error("Unknown Worker environment.");
  if (!config || typeof config !== "object")
    throw new Error("Missing generated Worker configuration.");
  const target = targets[environment];
  equal(config.name, target.name, "Worker name");
  equal(config.targetEnvironment, target.targetEnvironment, "Vite environment");
  equal(config.topLevelName, "endless-codex", "top-level Worker name");
  equal(config.workers_dev, false, "workers.dev disabled");
  equal(config.preview_urls, false, "preview URLs disabled");
  equal(config.version_metadata, { binding: "RELEASE_VERSION" }, "release version metadata");
  equal(config.routes, [{ pattern: target.hostname, custom_domain: true }], "custom domain");
  equal(config.vars, target.vars, "public environment variables");
  equal(
    config.triggers?.crons ?? [],
    environment === "development" ? ["*/10 * * * *"] : [],
    "scheduled maintenance",
  );
  equal(
    config.d1_databases?.map(({ binding, database_name, database_id, remote }) => ({
      binding,
      database_name,
      database_id,
      remote,
    })),
    [
      {
        binding: "DB",
        database_name: target.name,
        database_id: target.database,
        remote: false,
      },
    ],
    "D1 bindings",
  );
  equal(config.kv_namespaces, [{ binding: "KV", id: target.kv, remote: false }], "KV bindings");
  equal(config.queues?.producers ?? [], [], "no monitoring queue producers");
  equal(config.queues?.consumers ?? [], [], "no monitoring queue consumers");
  equal(
    config.ratelimits,
    [
      {
        name: "ANONYMOUS_RATE_LIMITER",
        namespace_id: target.rateLimits[0],
        simple: { limit: 60, period: 60 },
      },
      {
        name: "HEALTH_RATE_LIMITER",
        namespace_id: target.rateLimits[1],
        simple: { limit: 120, period: 60 },
      },
    ],
    "rate-limit namespaces",
  );
  equal(
    config.r2_buckets,
    [{ binding: "PROFILE_MEDIA", bucket_name: target.mediaBucket }],
    "R2 media binding",
  );
  equal(
    config.vectorize ?? [],
    environment === "development"
      ? [
          {
            binding: "RULESET_PLUGIN_INDEX",
            index_name: "endless-codex-dev-embeddings",
            remote: false,
          },
        ]
      : [],
    "ruleset Vectorize binding",
  );
  equal(
    config.ai ?? {},
    environment === "development" ? { binding: "RULESET_EMBEDDINGS", remote: false } : {},
    "ruleset AI binding",
  );
  // These additional capabilities are not implemented in this milestone. Adding them
  // requires extending the independently reviewed environment contract.
  for (const field of [
    "services",
    "durable_objects",
    "secrets_store_secrets",
    "workflows",
    "hyperdrive",
  ]) {
    if (field === "durable_objects") equal(config[field]?.bindings, [], field);
    else equal(config[field], [], field);
  }
  equal(config.assets?.run_worker_first, target.workerFirst, "API asset routing");
  equal(config.assets?.not_found_handling, "single-page-application", "SPA fallback");
  return target.name;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [environment, path, ...extra] = process.argv.slice(2);
    if (!path || extra.length)
      throw new Error(
        "Usage: node worker-build.mjs production|development <generated-wrangler.json>",
      );
    const config = JSON.parse(readFileSync(path, "utf8"));
    process.stdout.write("Verified Worker build: " + verifyWorkerBuild(environment, config) + "\n");
  } catch (error) {
    // Avoid logging parsed configuration or raw JSON parse errors.
    process.stderr.write(
      error instanceof Error &&
        /^(Worker build mismatch:|Unknown Worker environment|Missing generated Worker|Usage:)/.test(
          error.message,
        )
        ? error.message + "\n"
        : "Unable to verify Worker build configuration.\n",
    );
    process.exitCode = 1;
  }
}
