import { Buffer } from "node:buffer";
import { sha256 } from "./artifact.mjs";

const account = "9517bf561f1f713ab87d1523193c7cc5";
const worker = "endless-codex";
const base = "https://api.cloudflare.com/client/v4/accounts/" + account;
const script = "/workers/scripts/" + worker;
const uuid = /^[0-9a-f-]{36}$/;
export function cfClient(token, fetcher = globalThis.fetch) {
  if (!token) throw new Error("Cloudflare credential unavailable.");
  return async (path, method = "GET", body, uploadToken) => {
    const headers = { Authorization: "Bearer " + (uploadToken ?? token) };
    if (body && !(body instanceof globalThis.FormData)) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(body);
    }
    const response = await fetcher(base + path, { method, headers, body, redirect: "error" });
    if (!response.ok) throw new Error("Cloudflare operation failed: " + response.status);
    const value = await response.json();
    if (!value.success) throw new Error("Cloudflare operation rejected.");
    return value.result;
  };
}
export async function currentWeights(api) {
  const versions = (await api(script + "/deployments")).deployments?.[0]?.versions;
  if (
    !Array.isArray(versions) ||
    !versions.length ||
    versions.length > 2 ||
    versions.some(
      (v) =>
        !uuid.test(v.version_id) ||
        !Number.isInteger(v.percentage) ||
        v.percentage < 0 ||
        v.percentage > 100,
    ) ||
    versions.reduce((sum, v) => sum + v.percentage, 0) !== 100
  )
    throw new Error("Invalid current deployment.");
  return versions.map((v) => ({ version: v.version_id, percent: v.percentage }));
}
export async function currentStable(api) {
  const result = await api(script + "/deployments");
  const versions = result.deployments?.[0]?.versions;
  if (
    versions?.length !== 1 ||
    versions[0].percentage !== 100 ||
    !uuid.test(versions[0].version_id)
  )
    throw new Error("Production does not have exactly one stable version.");
  return versions[0].version_id;
}
export async function setTraffic(api, weights) {
  if (
    !weights.length ||
    weights.length > 2 ||
    weights.some(
      (x) =>
        !uuid.test(x.version) || !Number.isInteger(x.percent) || x.percent < 0 || x.percent > 100,
    ) ||
    weights.reduce((sum, x) => sum + x.percent, 0) !== 100
  )
    throw new Error("Invalid traffic allocation.");
  await api(script + "/deployments", "POST", {
    strategy: "percentage",
    versions: weights.map((x) => ({ version_id: x.version, percentage: x.percent })),
  });
  const versions = (await api(script + "/deployments")).deployments?.[0]?.versions;
  if (
    !versions ||
    versions.length !== weights.length ||
    !weights.every((x) =>
      versions.some((v) => v.version_id === x.version && v.percentage === x.percent),
    )
  )
    throw new Error("Traffic allocation readback failed.");
}
export async function uploadCandidate(api, files, config, commit) {
  const manifest = {},
    byHash = new Map();
  for (const [name, bytes] of files) {
    if (
      !name.startsWith("client/") ||
      name === "client/.assetsignore" ||
      name === "client/_headers" ||
      name === "client/_redirects"
    )
      continue;
    if (
      name.startsWith("client/.") ||
      name.endsWith("/.dev.vars") ||
      name.endsWith("/wrangler.json")
    )
      throw new Error("Unexpected public artifact.");
    const path = "/" + name.slice(7);
    const hash = sha256(
      bytes.toString("base64") + (path.includes(".") ? path.split(".").at(-1) : ""),
    ).slice(0, 32);
    manifest[path] = { hash, size: bytes.length };
    byHash.set(hash, bytes);
  }
  const session = await api(script + "/assets-upload-session", "POST", { manifest });
  let jwt = session.jwt;
  if (!jwt || !Array.isArray(session.buckets)) throw new Error("Asset upload session unavailable.");
  for (const [index, hashes] of session.buckets.entries()) {
    const form = new globalThis.FormData();
    for (const hash of hashes) {
      const bytes = byHash.get(hash);
      if (!bytes) throw new Error("Unrecognized requested asset.");
      form.append(
        hash,
        new globalThis.Blob([bytes.toString("base64")], { type: "application/null" }),
        hash,
      );
    }
    const result = await api("/workers/assets/upload?base64=true", "POST", form, jwt);
    if (result?.jwt) jwt = result.jwt;
    else if (index === session.buckets.length - 1)
      throw new Error("Asset completion token unavailable.");
  }
  const binding = [
    ...config.d1_databases.map((x) => ({ type: "d1", name: x.binding, id: x.database_id })),
    ...config.kv_namespaces.map((x) => ({
      type: "kv_namespace",
      name: x.binding,
      namespace_id: x.id,
    })),
    ...config.queues.producers.map((x) => ({
      type: "queue",
      name: x.binding,
      queue_name: x.queue,
    })),
    ...config.r2_buckets.map((x) => ({
      type: "r2_bucket",
      name: x.binding,
      bucket_name: x.bucket_name,
    })),
    ...config.ratelimits.map((x) => ({ type: "ratelimit", ...x })),
    { type: "version_metadata", name: "RELEASE_VERSION" },
  ];
  const meta = {
    main_module: "index.js",
    compatibility_date: config.compatibility_date,
    compatibility_flags: config.compatibility_flags,
    bindings: binding,
    assets: {
      jwt,
      config: {
        not_found_handling: "single-page-application",
        run_worker_first: config.assets.run_worker_first,
      },
    },
    annotations: { "workers/message": "Verified master " + commit },
  };
  const form = new globalThis.FormData();
  form.append(
    "metadata",
    new globalThis.Blob([JSON.stringify(meta)], { type: "application/json" }),
  );
  form.append(
    "index.js",
    new globalThis.Blob([files.get("endless_codex/index.js")], {
      type: "application/javascript+module",
    }),
    "index.js",
  );
  for (const name of ["_headers", "_redirects"]) {
    const bytes = files.get("client/" + name);
    if (bytes) form.append(name, new globalThis.Blob([bytes], { type: "text/plain" }), name);
  }
  const result = await api(script + "/versions", "POST", form);
  if (!uuid.test(result.id ?? "")) throw new Error("Version upload not confirmed.");
  return result.id;
}
