import assert from "node:assert/strict";
import { test } from "node:test";
import { createRollout, evaluateStage, stageWeights, verifyRollback } from "./rollout.mjs";

const old = "11111111-1111-4111-8111-111111111111";
const next = "22222222-2222-4222-8222-222222222222";
const now = 300_000;
// Synthetic test values only. Production thresholds require owner approval.
const policy = {
  minRequests: 100,
  minWindowSeconds: 60,
  maxErrorRate: 0.01,
  maxP95Ms: 500,
  maxEvidenceAgeSeconds: 60,
};
const approvals = {
  releaseVerified: true,
  bindingsVerified: true,
  schemaCompatible: true,
  assetsCompatible: true,
  rollbackAvailable: true,
  environmentReady: true,
  productionApproved: true,
};
const input = {
  environment: "production",
  worker: "endless-codex",
  previousVersion: old,
  candidateVersion: next,
  activeVersions: [{ version: old, percent: 100 }],
  approvals,
  policy,
};
const plan = createRollout(input);
function evidence(stage, extra = {}) {
  return {
    worker: plan.worker,
    environment: plan.environment,
    version: next,
    activeVersions: stageWeights(plan, stage),
    propagatedAtMs: 100_000,
    windowStartMs: 120_000,
    windowEndMs: 280_000,
    requests: 200,
    errors: 1,
    p95Ms: 250,
    healthOk: true,
    assetsOk: true,
    rollbackAvailable: true,
    schemaCompatible: true,
    assetsCompatible: true,
    ...extra,
  };
}
test("production advances 10, 25, 50, 100 only after passing each stage", () => {
  assert.deepEqual(plan.steps, [10, 25, 50, 100]);
  assert.deepEqual(stageWeights(plan, 0), [
    { version: old, percent: 90 },
    { version: next, percent: 10 },
  ]);
  for (let stage = 0; stage < 3; stage++) {
    assert.deepEqual(evaluateStage(plan, stage, evidence(stage), now), {
      action: "advance",
      stageIndex: stage + 1,
      weights: stageWeights(plan, stage + 1),
    });
  }
  assert.deepEqual(evaluateStage(plan, 3, evidence(3), now), { action: "complete" });
});
test("development uses one 100 percent stage", () => {
  const dev = createRollout({
    ...input,
    environment: "development",
    worker: "endless-codex-dev",
    approvals: { ...approvals, productionApproved: false },
  });
  assert.deepEqual(dev.steps, [100]);
  assert.deepEqual(stageWeights(dev, 0), [{ version: next, percent: 100 }]);
});
test("rejects missing approvals, wrong target, missing baseline, split baseline and invalid thresholds", () => {
  for (const override of [
    { worker: "endless-codex-dev" },
    { previousVersion: undefined },
    { candidateVersion: old },
    { activeVersions: [] },
    {
      activeVersions: [
        { version: old, percent: 90 },
        { version: next, percent: 10 },
      ],
    },
    { policy: {} },
    { policy: { ...policy, maxErrorRate: NaN } },
    ...Object.keys(approvals).map((key) => ({ approvals: { ...approvals, [key]: false } })),
  ])
    assert.throws(() => createRollout({ ...input, ...override }));
});
test("holds on missing, stale, insufficient or misattributed evidence", () => {
  assert.equal(evaluateStage(plan, 0, null, now).action, "hold");
  for (const extra of [
    { requests: 0, errors: 0 },
    { requests: 50, errors: 0 },
    { errors: -1 },
    { p95Ms: NaN },
    { version: old },
    { environment: "development" },
    { activeVersions: stageWeights(plan, 1) },
    { windowEndMs: 180_000 },
    { windowStartMs: 99_000 },
    { windowStartMs: 260_000 },
    { windowEndMs: now + 1 },
    { healthOk: undefined },
    { rollbackAvailable: false },
  ])
    assert.equal(evaluateStage(plan, 0, evidence(0, extra), now).action, "hold");
});
test("health, latency and error breaches request rollback to stable version", () => {
  for (const extra of [{ healthOk: false }, { assetsOk: false }, { errors: 3 }, { p95Ms: 501 }]) {
    const result = evaluateStage(plan, 0, evidence(0, extra), now);
    assert.equal(result.action, "rollback");
    assert.deepEqual(result.weights, [{ version: old, percent: 100 }]);
  }
});
test("escalates instead of rolling back when compatibility or availability is lost", () => {
  for (const gate of ["rollbackAvailable", "schemaCompatible", "assetsCompatible"]) {
    assert.equal(
      evaluateStage(plan, 0, evidence(0, { healthOk: false, [gate]: false }), now).action,
      "escalate",
    );
  }
});
test("rollback requires observed stable version and restored service", () => {
  const recovered = {
    worker: plan.worker,
    environment: plan.environment,
    version: old,
    activeVersions: [{ version: old, percent: 100 }],
    healthOk: true,
    assetsOk: true,
  };
  assert.equal(verifyRollback(plan, recovered).action, "recovered");
  for (const extra of [
    { version: next },
    { healthOk: false },
    { assetsOk: false },
    { activeVersions: [] },
  ]) {
    assert.equal(verifyRollback(plan, { ...recovered, ...extra }).action, "escalate");
  }
});
