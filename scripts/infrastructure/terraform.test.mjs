import assert from "node:assert/strict";
import { test } from "node:test";
import { terraformEnvironment } from "./terraform.mjs";

const names = [
  "CLOUDFLARE_API_TOKEN",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "GRAFANA_URL",
  "GRAFANA_AUTH",
];
const fixture = ["DEV", "PROD"]
  .flatMap((prefix) => names.map((key) => prefix + "_" + key + "=" + prefix + "-synthetic-" + key))
  .join("\n");

test("selects only the requested environment and excludes inherited credentials and debug options", () => {
  for (const target of ["dev", "prod"]) {
    const env = terraformEnvironment(target, fixture, {
      PATH: "/test/bin",
      CLOUDFLARE_API_TOKEN: "wrong",
      AWS_SESSION_TOKEN: "wrong",
      GRAFANA_AUTH: "wrong",
      TF_LOG: "TRACE",
      TF_CLI_ARGS: "-var=secret",
      TF_WORKSPACE: "wrong",
      VITE_FARO_URL: "public",
      PROD_GRAFANA_AUTH: "wrong",
    });
    for (const key of names) assert.equal(env[key], target.toUpperCase() + "-synthetic-" + key);
    assert.deepEqual(Object.keys(env).sort(), [...names, "PATH", "TF_IN_AUTOMATION"].sort());
  }
});

test("fails closed if credentials are absent or target is invalid", () => {
  assert.throws(
    () => terraformEnvironment("prod", "DEV_GRAFANA_AUTH=synthetic", {}),
    /Missing infrastructure credentials: PROD_/,
  );
  assert.throws(
    () => terraformEnvironment("staging", fixture, {}),
    /Choose dev or prod explicitly/,
  );
});

test("requires the requested environment's temporary R2 session token", () => {
  const incomplete = fixture
    .split("\n")
    .filter((line) => !line.startsWith("DEV_AWS_SESSION_TOKEN="))
    .join("\n");
  assert.throws(
    () => terraformEnvironment("dev", incomplete, { AWS_SESSION_TOKEN: "inherited" }),
    /DEV_AWS_SESSION_TOKEN/,
  );
});

test("isolates provider credentials and allows Cloudflare checks before Grafana enrollment", () => {
  const cloudflareOnly = fixture
    .split("\n")
    .filter((line) => !line.includes("GRAFANA_"))
    .join("\n");
  const env = terraformEnvironment(
    "dev",
    cloudflareOnly,
    { GRAFANA_AUTH: "inherited" },
    "cloudflare",
  );
  assert.equal(env.CLOUDFLARE_API_TOKEN, "DEV-synthetic-CLOUDFLARE_API_TOKEN");
  assert.equal(env.GRAFANA_AUTH, undefined);
  assert.throws(() => terraformEnvironment("dev", cloudflareOnly, {}, "grafana"), /DEV_GRAFANA_/);
  const grafana = terraformEnvironment("prod", fixture, {}, "grafana");
  assert.equal(grafana.CLOUDFLARE_API_TOKEN, undefined);
  assert.equal(grafana.GRAFANA_AUTH, "PROD-synthetic-GRAFANA_AUTH");
});
