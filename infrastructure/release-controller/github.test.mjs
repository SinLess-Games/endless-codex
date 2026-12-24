import assert from "node:assert/strict";
import { test } from "node:test";
import { findMasterCandidate } from "./github.mjs";

const commit = "a".repeat(40);
const names = [
  "Phase 2 foundation checks",
  "GitHub-hosted runner readiness",
  "Housekeeping",
  "Commit conventions",
];
const runs = names.map((name, i) => ({
  id: i + 1,
  name,
  head_sha: commit,
  head_branch: "master",
  event: "push",
  status: "completed",
  conclusion: "success",
  path: ".github/workflows/phase-2-checks.yml",
}));
const artifact = {
  id: 12,
  name: "worker-candidates-" + commit,
  expired: false,
  digest: "sha256:" + "b".repeat(64),
};
function reader(overrides = {}) {
  return async (path) => {
    if (path.startsWith("/git/ref")) return { object: { sha: commit } };
    if (path.startsWith("/actions/runs?")) return { workflow_runs: overrides.runs ?? runs };
    return { artifacts: overrides.artifacts ?? [artifact] };
  };
}
test("verifies exact master push and immutable successful CI artifact", async () => {
  assert.deepEqual(await findMasterCandidate(reader()), {
    status: "waiting_owner_approval",
    commit,
    runId: 1,
    artifactId: 12,
    digest: artifact.digest,
  });
});
test("rejects PR runs, failed or newer pending runs, missing checks, expired and ambiguous artifacts", async () => {
  for (const candidateRuns of [
    runs.map((r) => ({ ...r, event: "pull_request" })),
    runs.slice(1),
    [...runs, { ...runs[0], id: 100, status: "in_progress" }],
    runs.map((r) => ({ ...r, conclusion: "failure" })),
  ])
    assert.equal((await findMasterCandidate(reader({ runs: candidateRuns }))).status, "waiting_ci");
  for (const artifacts of [[], [{ ...artifact, expired: true }], [artifact, artifact]])
    assert.equal((await findMasterCandidate(reader({ artifacts }))).status, "waiting_artifact");
  await assert.rejects(findMasterCandidate(reader({ artifacts: [{ ...artifact, digest: null }] })));
});

test("automatic authorization requires current effective rules and historical non-bypassed protected merge", async () => {
  const { verifyProtectedMaster } = await import("./github.mjs");
  const ruleset_id = 30284256;
  const types = [
    "creation",
    "deletion",
    "non_fast_forward",
    "required_linear_history",
    "pull_request",
    "required_status_checks",
  ];
  const contexts = [
    "Typecheck, lint, tests and Worker dry run",
    "security-scan",
    "require-linked-issue",
    "Check commit messages and PR title",
  ];
  const pr = {
    required_approving_review_count: 1,
    dismiss_stale_reviews_on_push: true,
    require_last_push_approval: true,
    required_review_thread_resolution: true,
    allowed_merge_methods: ["squash"],
  };
  const statuses = {
    strict_required_status_checks_policy: true,
    do_not_enforce_on_create: false,
    required_status_checks: contexts.map((context) => ({ context, integration_id: 15368 })),
  };
  const replies = {
    "/": { private: false, default_branch: "master" },
    "/rulesets/30284256": {
      enforcement: "active",
      bypass_actors: [],
      conditions: { ref_name: { include: ["~DEFAULT_BRANCH"], exclude: [] } },
    },
    "/rules/branches/master": types.map((type) => ({
      type,
      ruleset_id,
      parameters:
        type === "pull_request" ? pr : type === "required_status_checks" ? statuses : null,
    })),
    "/rulesets/rule-suites?ref=refs%2Fheads%2Fmaster&per_page=100": [
      { id: 1, after_sha: commit, ref: "refs/heads/master", result: "pass" },
    ],
    "/rulesets/rule-suites/1": {
      after_sha: commit,
      ref: "refs/heads/master",
      result: "pass",
      evaluation_result: "pass",
      rule_evaluations: types.map((rule_type) => ({
        rule_type,
        rule_source: { id: ruleset_id },
        result: "pass",
        enforcement: "active",
      })),
    },
    ["/commits/" + commit + "/pulls"]: [
      {
        merge_commit_sha: commit,
        merged_at: "now",
        base: { ref: "master", repo: { full_name: "SinLess-Games/endless-codex" } },
      },
    ],
  };
  assert.equal(await verifyProtectedMaster(async (path) => replies[path], commit), true);
  for (const [path, replacement] of [
    ["/rulesets/30284256", { ...replies["/rulesets/30284256"], bypass_actors: null }],
    ["/rulesets/30284256", { ...replies["/rulesets/30284256"], bypass_actors: [{ id: 2 }] }],
    ["/rulesets/rule-suites?ref=refs%2Fheads%2Fmaster&per_page=100", []],
    ["/rulesets/rule-suites/1", { ...replies["/rulesets/rule-suites/1"], result: "bypass" }],
    ["/commits/" + commit + "/pulls", []],
  ])
    assert.equal(
      await verifyProtectedMaster(
        async (key) => (key === path ? replacement : replies[key]),
        commit,
      ),
      false,
    );
});
