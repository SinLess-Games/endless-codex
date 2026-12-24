import { Buffer } from "node:buffer";
const repository = "SinLess-Games/endless-codex";
const base = "https://api.github.com/repos/" + repository;
const shaPattern = /^[0-9a-f]{40}$/;
const rulesetId = 30284256;
const requiredContexts = [
  "Typecheck, lint, tests and Worker dry run",
  "security-scan",
  "require-linked-issue",
  "Check commit messages and PR title",
];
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

// Read-only credential health evidence. No token, repository response or
// rule contents are logged; the owner can see whether the independent gate
// is reachable even while master has no releasable candidate.
export async function protectedMasterAccess(read, commit) {
  try {
    const rule = await read("/rulesets/" + rulesetId);
    if (!Array.isArray(rule.bypass_actors)) return false;
    const effective = await read("/rules/branches/master");
    const suites = await read("/rulesets/rule-suites?ref=refs%2Fheads%2Fmaster&per_page=100");
    const pulls = await read("/commits/" + commit + "/pulls");
    return Array.isArray(effective) && Array.isArray(suites) && Array.isArray(pulls);
  } catch {
    return false;
  }
}
// A current ruleset is insufficient on its own: only a protected update
// evaluated by GitHub and a merged PR for the exact commit can authorize
// unattended production. The provider must explicitly expose bypass actors.
export async function verifyProtectedMaster(read, commit) {
  if (!shaPattern.test(commit ?? "")) return false;
  try {
    const repo = await read("/");
    if (repo.private !== false || repo.default_branch !== "master") return false;
    const effective = await read("/rules/branches/master");
    const rule = await read("/rulesets/" + rulesetId);
    if (
      rule.enforcement !== "active" ||
      !Array.isArray(rule.bypass_actors) ||
      rule.bypass_actors.length !== 0 ||
      JSON.stringify(rule.conditions?.ref_name?.include) !== '["~DEFAULT_BRANCH"]' ||
      JSON.stringify(rule.conditions?.ref_name?.exclude) !== "[]" ||
      !Array.isArray(effective)
    )
      return false;
    const required = [
      "creation",
      "deletion",
      "non_fast_forward",
      "required_linear_history",
      "pull_request",
      "required_status_checks",
    ];
    for (const type of required) {
      if (!effective.some((x) => x.type === type && x.ruleset_id === rulesetId)) return false;
    }
    const pr = effective.find(
      (x) => x.type === "pull_request" && x.ruleset_id === rulesetId,
    )?.parameters;
    const statuses = effective.find(
      (x) => x.type === "required_status_checks" && x.ruleset_id === rulesetId,
    )?.parameters;
    if (
      !(pr?.required_approving_review_count >= 1) ||
      pr.dismiss_stale_reviews_on_push !== true ||
      pr.require_last_push_approval !== true ||
      pr.required_review_thread_resolution !== true ||
      JSON.stringify(pr.allowed_merge_methods) !== '["squash"]' ||
      statuses?.strict_required_status_checks_policy !== true ||
      statuses.do_not_enforce_on_create !== false ||
      !requiredContexts.every((context) =>
        statuses.required_status_checks?.some(
          (x) => x.context === context && x.integration_id === 15368,
        ),
      )
    )
      return false;
    // The rule suites endpoint requires Administration: read and confirms
    // the historical update, not just today's policy. Missing evidence is
    // intentionally not interpreted as authorization.
    const suites = await read("/rulesets/rule-suites?ref=refs%2Fheads%2Fmaster&per_page=100");
    const suite = suites.find(
      (x) => x.after_sha === commit && x.ref === "refs/heads/master" && x.result === "pass",
    );
    if (!Number.isSafeInteger(suite?.id)) return false;
    const detail = await read("/rulesets/rule-suites/" + suite.id);
    if (
      detail.after_sha !== commit ||
      detail.ref !== "refs/heads/master" ||
      detail.result !== "pass" ||
      detail.evaluation_result !== "pass" ||
      !required.every((type) =>
        detail.rule_evaluations?.some(
          (x) =>
            x.rule_type === type &&
            x.result === "pass" &&
            x.enforcement === "active" &&
            x.rule_source?.id === rulesetId,
        ),
      )
    )
      return false;
    const pulls = await read("/commits/" + commit + "/pulls");
    return pulls.some(
      (x) =>
        x.merge_commit_sha === commit &&
        x.merged_at &&
        x.base?.ref === "master" &&
        x.base?.repo?.full_name?.toLowerCase() === repository.toLowerCase(),
    );
  } catch {
    return false;
  }
}

export function githubReader(token, request = globalThis.fetch) {
  if (typeof token !== "string" || !token) throw new Error("GitHub credential unavailable.");
  return async (path) => {
    // Requests stay on the fixed GitHub repository API; never forward PATs
    // to a redirect or a caller-supplied URL.
    if (
      !/^(?:\/|\/git\/ref\/heads\/master|\/actions\/runs\?[^#]+|\/actions\/runs\/[0-9]+\/artifacts\?per_page=100|\/rules\/branches\/master|\/rulesets\/30284256|\/rulesets\/rule-suites\?ref=refs%2Fheads%2Fmaster&per_page=100|\/rulesets\/rule-suites\/[0-9]+|\/commits\/[0-9a-f]{40}\/pulls)$/.test(
        path,
      )
    )
      throw new Error("Unexpected GitHub request.");
    const result = await request(base + (path === "/" ? "" : path), {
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
