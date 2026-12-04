import assert from "node:assert/strict";
import { isDeepStrictEqual, parseEnv } from "node:util";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { unstable_readConfig } from "wrangler";

const [action = "--check", ...extra] = process.argv.slice(2);
if (!["--apply", "--check"].includes(action) || extra.length) {
  throw new Error("Expected --check or --apply. This command only targets development.");
}

const config = fileURLToPath(new URL("../../wrangler.json", import.meta.url));
const dev = unstable_readConfig({ config, env: "dev" });
const prod = unstable_readConfig({ config });
const bucket = dev.r2_buckets?.find((entry) => entry.binding === "PROFILE_MEDIA")?.bucket_name;
assert.equal(dev.name, "endless-codex-dev");
assert.equal(dev.vars?.APP_ENV, "development");
assert.equal(bucket, "endless-codex-assets-dev");
assert.equal(
  prod.r2_buckets?.find((entry) => entry.binding === "PROFILE_MEDIA")?.bucket_name,
  "endless-codex-assets-prod",
);
const keys = parseEnv(readFileSync(new URL("../../infrastructure/.env", import.meta.url), "utf8"));
const token = keys.DEV_CLOUDFLARE_API_TOKEN;
if (!/^[A-Za-z0-9_-]{20,250}$/.test(token ?? "")) {
  throw new Error("Missing or malformed development Cloudflare token.");
}

async function call(path, body) {
  const response = await fetch("https://api.cloudflare.com/client/v4" + path, {
    method: body ? "PUT" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok)
    throw new Error("Cloudflare rejected the development request (" + response.status + ").");
  const result = await response.json();
  if (!result.success) throw new Error("Cloudflare did not confirm the development operation.");
  return result.result;
}

let account = dev.account_id;
if (!account) {
  const accounts = await call("/accounts");
  if (!Array.isArray(accounts) || accounts.length !== 1) {
    throw new Error("Could not verify a unique Cloudflare account.");
  }
  account = accounts[0].id;
}
assert.match(account, /^[0-9a-f]{32}$/);
const endpoint = "/accounts/" + account + "/r2/buckets/" + bucket + "/lifecycle";

// Keep in sync with privateExportKey in account-private-media.ts. Do not use
// profiles/ as the prefix: uploads, selections and catalog art have no TTL.
const prefix = "profiles/exports/v1/";
const rule = {
  id: "expire-private-account-exports-v1",
  enabled: true,
  conditions: { prefix },
  deleteObjectsTransition: { condition: { type: "Age", maxAge: 86_400 } },
};

const sameRule = (candidate) => isDeepStrictEqual(candidate, rule);
const read = async () => {
  const { rules } = await call(endpoint);
  if (!Array.isArray(rules)) throw new Error("Unexpected lifecycle response.");
  return rules;
};
const before = await read();
const existing = before.find((candidate) => candidate.id === rule.id);
if (existing && !sameRule(existing))
  throw new Error("The existing export rule differs; no changes made.");
if (!existing && action === "--apply") {
  if (
    before.some((candidate) => {
      const other = candidate.conditions?.prefix ?? "";
      return (
        candidate.enabled &&
        candidate.deleteObjectsTransition &&
        (prefix.startsWith(other) || other.startsWith(prefix))
      );
    })
  )
    throw new Error("An existing deletion rule overlaps the export prefix; no changes made.");
  // The lifecycle endpoint replaces the rule set. Retain all existing rules.
  await call(endpoint, { rules: [...before, rule] });
}
const after = await read();
if (!before.every((candidate) => after.some((actual) => isDeepStrictEqual(actual, candidate)))) {
  throw new Error("An existing lifecycle rule changed unexpectedly; review the bucket.");
}
if (after.filter(sameRule).length !== 1) {
  console.error("Export retention rule is not active in development.");
  process.exitCode = 1;
} else {
  console.log(bucket + ": verified 24-hour object expiration for " + prefix);
}
