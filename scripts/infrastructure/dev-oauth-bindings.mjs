import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { verifyWorkerBuild } from "./worker-build.mjs";

export const developmentOAuthSecretNames = Object.freeze([
  "AUTH_DISCORD_ID",
  "AUTH_DISCORD_SECRET",
  "AUTH_GOOGLE_ID",
  "AUTH_GOOGLE_SECRET",
]);

/** Prepare a private deployment copy after checking the untouched CI artifact.
 * Never put credentials or the account-specific store locator in Git.
 */
export function addDevelopmentOAuthBindings(config, storeId) {
  verifyWorkerBuild("development", config);
  assert.match(storeId, /^[a-f0-9]{32}$/, "Expected authorized Secrets Store ID");
  return {
    ...config,
    secrets_store_secrets: developmentOAuthSecretNames.map((name) => ({
      binding: name,
      store_id: storeId,
      secret_name: name,
    })),
  };
}

if (process.argv[1] && new URL(import.meta.url).pathname === process.argv[1]) {
  const [source, destination] = process.argv.slice(2);
  if (!source || !destination || source === destination)
    throw new Error("Provide separate source and destination configurations.");
  const config = JSON.parse(readFileSync(source, "utf8"));
  const result = addDevelopmentOAuthBindings(config, process.env.EC_DEV_OAUTH_STORE_ID ?? "");
  writeFileSync(destination, JSON.stringify(result), { mode: 0o600 });
  console.log("Verified and staged four development-only OAuth Secrets Store bindings.");
}
