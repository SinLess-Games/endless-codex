import { sha256 } from "./artifact.mjs";
const origin = "https://endless-codex.com";
export async function probeVersion(version, request = globalThis.fetch) {
  const headers = {
    "Cloudflare-Workers-Version-Overrides": 'endless-codex="' + version + '"',
    "Cache-Control": "no-cache",
  };
  const start = Date.now();
  try {
    const response = await request(origin + "/api/v1/health/detailed", {
      headers,
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(5000),
    });
    if (!response.ok || response.headers.get("X-Endless-Codex-Worker-Version") !== version)
      return { verified: false, reason: "version_or_status" };
    const body = await response.json();
    if (
      body?.service !== "endless-codex" ||
      body?.checks?.runtime?.status !== "ok" ||
      body?.checks?.database?.status !== "ok" ||
      body?.checks?.kv?.status !== "ok"
    )
      return { verified: false, reason: "dependencies" };
    return { verified: true, durationMs: Date.now() - start };
  } catch {
    return { verified: false, reason: "unavailable" };
  }
}

// Static asset routing can bypass the Worker. Require the exact bytes seen
// by clients, not merely a 200 SPA fallback. Asset equality is separately
// enforced for both the previous and candidate versions.
export async function probeRelease(version, manifest, request = globalThis.fetch) {
  const headers = {
    "Cloudflare-Workers-Version-Overrides": 'endless-codex="' + version + '"',
    "Cache-Control": "no-cache",
  };
  if (!manifest?.assets?.["client/index.html"])
    return { verified: false, reason: "missing_assets" };
  try {
    for (let i = 0; i < 3; i++) {
      if (!(await probeVersion(version, request)).verified)
        return { verified: false, reason: "health" };
    }
    for (const [name, hash] of Object.entries(manifest.assets)) {
      if (["client/_headers", "client/_redirects", "client/.assetsignore"].includes(name)) continue;
      if (!name.startsWith("client/") || !/^[0-9a-f]{64}$/.test(hash))
        return { verified: false, reason: "asset_manifest" };
      const path =
        name === "client/index.html"
          ? "/"
          : "/" + name.slice(7).split("/").map(encodeURIComponent).join("/");
      const response = await request(origin + path, {
        headers,
        redirect: "error",
        signal: globalThis.AbortSignal.timeout(10000),
      });
      if (
        !response.ok ||
        (path.endsWith(".js") &&
          !/javascript|ecmascript/i.test(response.headers.get("content-type") ?? "")) ||
        (path.endsWith(".css") && !/text\/css/i.test(response.headers.get("content-type") ?? "")) ||
        sha256(new Uint8Array(await response.arrayBuffer())) !== hash
      )
        return { verified: false, reason: "asset_bytes" };
    }
    return { verified: true };
  } catch {
    return { verified: false, reason: "asset_unavailable" };
  }
}
