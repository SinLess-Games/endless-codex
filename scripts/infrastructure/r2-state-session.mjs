import { createHash, createHmac, randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import { readFileSync, statSync, writeFileSync, renameSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { homedir } from "node:os";
import { parseEnv } from "node:util";
import { fileURLToPath } from "node:url";
import process from "node:process";

const account = "9517bf561f1f713ab87d1523193c7cc5";
const bucket = "sinless-industries";
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");

// CF R2 local signing: fixed audience, bucket, operations and prefix, never user input.
export function mintStateSession(target, parent, now = Math.floor(Date.now() / 1000)) {
  if (!["dev", "prod"].includes(target)) throw new Error("Unknown state environment.");
  if (
    !/^[a-f0-9]{32}$/i.test(parent?.accessKeyId) ||
    !/^[a-f0-9]{64}$/i.test(parent?.secretAccessKey)
  ) {
    throw new Error("Invalid R2 parent credentials.");
  }
  if (!Number.isSafeInteger(now) || now <= 0) throw new Error("Invalid session clock.");
  const claims = {
    bucket,
    scope: "object-read-write",
    paths: { prefixPaths: [`endless-codex/terraform/${target}/`], objectPaths: [] },
    sub: account,
    iss: parent.accessKeyId,
    aud: `${account}.r2.cloudflarestorage.com`,
    iat: now,
    exp: now + 3600,
  };
  const unsigned = `${encode({ alg: "HS256", typ: "JWT" })}.${encode(claims)}`;
  const jwt = `${unsigned}.${createHmac("sha256", parent.secretAccessKey).update(unsigned).digest("base64url")}`;
  return {
    AWS_ACCESS_KEY_ID: parent.accessKeyId,
    AWS_SECRET_ACCESS_KEY: createHash("sha256").update(jwt).digest("hex"),
    AWS_SESSION_TOKEN: Buffer.from(`jwt/${jwt}`).toString("base64"),
  };
}

function privateFile(path) {
  const st = statSync(path);
  if (!st.isFile() || (st.mode & 0o077) !== 0 || (process.getuid && st.uid !== process.getuid())) {
    throw new Error("Credential files must be owner-only regular files.");
  }
  return readFileSync(path, "utf8");
}

function main() {
  const [
    parentFile = resolve(homedir(), ".config/endless-codex/r2-state-parent.json"),
    envFile = fileURLToPath(new URL("../../infrastructure/.env", import.meta.url)),
    ...extra
  ] = process.argv.slice(2);
  if (extra.length || resolve(parentFile) === resolve(envFile))
    throw new Error("Specify separate parent and environment files.");
  const parent = JSON.parse(privateFile(parentFile));
  const original = parseEnv(privateFile(envFile));
  const values = {};
  for (const target of ["dev", "prod"]) {
    const prefix = target.toUpperCase() + "_";
    for (const key of ["CLOUDFLARE_API_TOKEN", "GRAFANA_URL", "GRAFANA_AUTH"]) {
      if (typeof original[prefix + key] !== "string" || !original[prefix + key].trim())
        throw new Error("Provider credentials missing.");
      values[prefix + key] = original[prefix + key];
    }
    for (const [key, value] of Object.entries(mintStateSession(target, parent)))
      values[prefix + key] = value;
  }
  const text =
    Object.entries(values)
      .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
      .join("\n") + "\n";
  const parsed = parseEnv(text);
  if (Object.entries(values).some(([key, value]) => parsed[key] !== value))
    throw new Error("Credential encoding could not be verified.");
  const tmp = `${envFile}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, text, { mode: 0o600, flag: "wx" });
    renameSync(tmp, envFile);
  } finally {
    rmSync(tmp, { force: true });
  }
  console.log("Refreshed separate one-hour R2 state sessions; authentication not yet verified.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch {
    console.error(
      "State session renewal failed; check the owner-only parent and infrastructure credential files.",
    );
    process.exitCode = 1;
  }
}
