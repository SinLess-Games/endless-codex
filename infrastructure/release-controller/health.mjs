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
