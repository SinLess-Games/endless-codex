import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyWorkerBuild } from "./worker-build.mjs";

const config = {
  name: "endless-codex-dev",
  targetEnvironment: "dev",
  topLevelName: "endless-codex",
  workers_dev: false,
  preview_urls: false,
  version_metadata: { binding: "RELEASE_VERSION" },
  routes: [{ pattern: "dev.endless-codex.com", custom_domain: true }],
  vars: {
    APP_ENV: "development",
    AUTH_ANDROID_HOSTED_DEV_ENABLED: "true",
    AUTH_NATIVE_HOSTED_SYNC_ENABLED: "true",
    AUTH_NATIVE_HOSTED_CAMPAIGN_SYNC_ENABLED: "true",
  },
  d1_databases: [
    {
      binding: "DB",
      database_name: "endless-codex-dev",
      database_id: "6e61d5e3-a4b6-44da-8db0-e3bc963ee595",
      remote: false,
    },
  ],
  kv_namespaces: [{ binding: "KV", id: "1a8c0aa853cf497191b826587b704113", remote: false }],
  queues: {
    producers: [{ binding: "OTLP_QUEUE", queue: "endless-codex-otlp-dev" }],
    consumers: [
      {
        queue: "endless-codex-otlp-dev",
        max_batch_size: 10,
        max_batch_timeout: 5,
        max_concurrency: 2,
        max_retries: 4,
        dead_letter_queue: "endless-codex-otlp-dev-dlq",
      },
    ],
  },
  ratelimits: [
    { name: "ANONYMOUS_RATE_LIMITER", namespace_id: "2001", simple: { limit: 60, period: 60 } },
    { name: "HEALTH_RATE_LIMITER", namespace_id: "2002", simple: { limit: 120, period: 60 } },
  ],
  r2_buckets: [{ binding: "PROFILE_MEDIA", bucket_name: "endless-codex-assets-dev" }],
  services: [],
  durable_objects: { bindings: [] },
  secrets_store_secrets: [],
  vectorize: [],
  workflows: [],
  hyperdrive: [],
  assets: {
    run_worker_first: ["/api", "/api/*", "/.well-known/assetlinks.json"],
    not_found_handling: "single-page-application",
  },
};

test("accepts a matching flattened development build and rejects it as production", () => {
  assert.equal(verifyWorkerBuild("development", config), "endless-codex-dev");
  assert.throws(() => verifyWorkerBuild("production", config), /Worker name/);
  assert.throws(() => verifyWorkerBuild("constructor", config), /Unknown Worker environment/);
});

test("rejects mixed production resources and remote local-dev bindings", () => {
  for (const change of [
    (c) => {
      c.d1_databases[0].database_id = "5aff6aca-1fd1-4697-bd02-fce806e6bd10";
    },
    (c) => {
      c.kv_namespaces[0].id = "96793619c5bc405aaed064809a928735";
    },
    (c) => {
      c.kv_namespaces[0].remote = true;
    },
    (c) => {
      c.queues.consumers[0].dead_letter_queue = "endless-codex-otlp-dlq";
    },
    (c) => {
      c.ratelimits[0].namespace_id = "1001";
    },
    (c) => {
      c.r2_buckets[0].bucket_name = "endless-codex-assets-prod";
    },
    (c) => {
      c.r2_buckets[0].remote = true;
    },
    (c) => {
      delete c.vars.AUTH_NATIVE_HOSTED_CAMPAIGN_SYNC_ENABLED;
    },
  ]) {
    const copy = structuredClone(config);
    change(copy);
    assert.throws(() => verifyWorkerBuild("development", copy), /Worker build mismatch/);
  }
});

test("rejects public bypasses, unknown variables and unreviewed capabilities", () => {
  for (const change of [
    (c) => {
      c.workers_dev = true;
    },
    (c) => {
      c.preview_urls = true;
    },
    (c) => {
      c.routes.push({ pattern: "endless-codex.com", custom_domain: true });
    },
    (c) => {
      c.vars.UNKNOWN = "synthetic-sensitive-value";
    },
    (c) => {
      c.r2_buckets.push({ binding: "STATE", bucket_name: "state" });
    },
    (c) => {
      c.assets.run_worker_first = [];
    },
  ]) {
    const copy = structuredClone(config);
    change(copy);
    assert.throws(
      () => verifyWorkerBuild("development", copy),
      (error) =>
        /Worker build mismatch/.test(error.message) &&
        !error.message.includes("synthetic-sensitive-value"),
    );
  }
});

test("production denies hosted-development flags, routes and media bindings", () => {
  const prod = structuredClone(config);
  Object.assign(prod, {
    name: "endless-codex",
    targetEnvironment: "",
    vars: {},
    routes: [{ pattern: "endless-codex.com", custom_domain: true }],
    d1_databases: [
      {
        binding: "DB",
        database_name: "endless-codex",
        database_id: "5aff6aca-1fd1-4697-bd02-fce806e6bd10",
        remote: false,
      },
    ],
    kv_namespaces: [{ binding: "KV", id: "96793619c5bc405aaed064809a928735", remote: false }],
    r2_buckets: [{ binding: "PROFILE_MEDIA", bucket_name: "endless-codex-assets-prod" }],
    assets: { run_worker_first: ["/api", "/api/*"], not_found_handling: "single-page-application" },
  });
  prod.queues.producers[0].queue = "endless-codex-otlp";
  prod.queues.consumers[0].queue = "endless-codex-otlp";
  prod.queues.consumers[0].dead_letter_queue = "endless-codex-otlp-dlq";
  prod.ratelimits[0].namespace_id = "1001";
  prod.ratelimits[1].namespace_id = "1002";
  assert.equal(verifyWorkerBuild("production", prod), "endless-codex");
  for (const change of [
    (c) => {
      c.vars.AUTH_NATIVE_HOSTED_CAMPAIGN_SYNC_ENABLED = "true";
    },
    (c) => {
      c.r2_buckets[0].bucket_name = "endless-codex-assets-dev";
    },
    (c) => {
      c.assets.run_worker_first.push("/.well-known/assetlinks.json");
    },
  ]) {
    const copy = structuredClone(prod);
    change(copy);
    assert.throws(() => verifyWorkerBuild("production", copy), /Worker build mismatch/);
  }
});
