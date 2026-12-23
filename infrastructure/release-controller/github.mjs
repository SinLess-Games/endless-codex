import { Buffer } from "node:buffer";
const repository = "SinLess-Games/endless-codex";
const base = "https://api.github.com/repos/" + repository;
const shaPattern = /^[0-9a-f]{40}$/;
const checks = [
  "Phase 2 foundation checks",
  "GitHub-hosted runner readiness",
  "Housekeeping",
  "Commit conventions",
];

export async function findMasterCandidate(read) {
  const ref = await read("/git/ref/heads/master");
  const commit = ref?.object?.sha;
  if (typeof commit !== "string" || !shaPattern.test(commit))
    throw new Error("Master source unavailable.");
  const runs = await read(
    "/actions/runs?branch=master&event=push&head_sha=" + commit + "&per_page=100",
  );
  const verified = new Map();
  for (const name of checks) {
    const matches = (runs.workflow_runs ?? [])
      .filter(
        (run) =>
          run.name === name &&
          run.head_sha === commit &&
          run.head_branch === "master" &&
          run.event === "push",
      )
      .sort((a, b) => b.id - a.id);
    const run = matches[0];
    if (!run || run.status !== "completed" || run.conclusion !== "success")
      return { status: "waiting_ci", commit };
    verified.set(name, run);
  }
  const run = verified.get(checks[0]);
  if (run.path?.split("@")[0] !== ".github/workflows/phase-2-checks.yml")
    throw new Error("Unexpected foundation workflow.");
  const artifacts = await read("/actions/runs/" + run.id + "/artifacts?per_page=100");
  const matches = (artifacts.artifacts ?? []).filter(
    (artifact) => artifact.name === "worker-candidates-" + commit && !artifact.expired,
  );
  if (matches.length !== 1) return { status: "waiting_artifact", commit };
  const artifact = matches[0];
  if (!Number.isSafeInteger(artifact.id) || !/^sha256:[0-9a-f]{64}$/.test(artifact.digest ?? ""))
    throw new Error("Immutable artifact identity unavailable.");
  return {
    status: "waiting_owner_approval",
    commit,
    runId: run.id,
    artifactId: artifact.id,
    digest: artifact.digest,
  };
}

export function githubReader(token, request = globalThis.fetch) {
  if (typeof token !== "string" || !token) throw new Error("GitHub credential unavailable.");
  return async (path) => {
    // Requests stay on the fixed GitHub repository API; never forward PATs
    // to a redirect or a caller-supplied URL.
    if (
      !/^\/(git\/ref\/heads\/master|actions\/runs\?|actions\/runs\/[0-9]+\/artifacts\?)/.test(path)
    )
      throw new Error("Unexpected GitHub request.");
    const result = await request(base + path, {
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "User-Agent": "endless-codex-release-controller",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      redirect: "error",
    });
    if (!result.ok) throw new Error("GitHub verification unavailable: " + result.status);
    return result.json();
  };
}

export async function downloadCandidate(token, artifactId, request = globalThis.fetch) {
  if (!Number.isSafeInteger(artifactId) || artifactId <= 0) throw new Error("Invalid artifact ID.");
  const response = await request(base + "/actions/artifacts/" + artifactId + "/zip", {
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "User-Agent": "endless-codex-release-controller",
    },
    redirect: "manual",
  });
  if (response.status !== 302) throw new Error("Artifact download unavailable.");
  const url = new globalThis.URL(response.headers.get("Location") ?? "");
  if (url.protocol !== "https:" || !url.hostname.endsWith(".blob.core.windows.net"))
    throw new Error("Unexpected artifact download destination.");
  // The redirect is a presigned URL; never send the GitHub token to it.
  const file = await request(url, { redirect: "error" });
  if (!file.ok || !file.body) throw new Error("Artifact download failed.");
  const reader = file.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > 24 * 1024 * 1024) throw new Error("Artifact exceeds controller size limit.");
      chunks.push(Buffer.from(item.value));
    }
  } finally {
    await reader.cancel();
  }
  return Buffer.concat(chunks);
}
