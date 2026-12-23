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
