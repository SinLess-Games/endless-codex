/** Pure rollout policy. This module never invokes a deployment or mutates infrastructure. */
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const targets = {
  development: { worker: "endless-codex-dev", steps: [100] },
  production: { worker: "endless-codex", steps: [10, 25, 50, 100] },
};
function requireCondition(condition, message) {
  if (!condition) throw new Error(message);
}
function validNumber(value, minimum, maximum = Infinity) {
  return (
    typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= maximum
  );
}
function validatePolicy(policy) {
  requireCondition(
    policy &&
      Number.isSafeInteger(policy.minRequests) &&
      policy.minRequests > 0 &&
      validNumber(policy.minWindowSeconds, 1) &&
      validNumber(policy.maxErrorRate, 0, 1) &&
      validNumber(policy.maxP95Ms, 1) &&
      validNumber(policy.maxEvidenceAgeSeconds, 1),
    "Explicit, valid health thresholds are required.",
  );
}
export function createRollout({
  environment,
  worker,
  previousVersion,
  candidateVersion,
  activeVersions,
  approvals,
  policy,
}) {
  const target = targets[environment];
  requireCondition(target && worker === target.worker, "Wrong release environment or Worker.");
  requireCondition(
    uuid.test(previousVersion) &&
      uuid.test(candidateVersion) &&
      previousVersion.toLowerCase() !== candidateVersion.toLowerCase(),
    "A distinct known-good previous version is required; bootstrap separately.",
  );
  requireCondition(
    Array.isArray(activeVersions) &&
      activeVersions.length === 1 &&
      activeVersions[0].version === previousVersion &&
      activeVersions[0].percent === 100,
    "Existing deployment must match the recorded stable version.",
  );
  for (const gate of [
    "releaseVerified",
    "bindingsVerified",
    "schemaCompatible",
    "assetsCompatible",
    "rollbackAvailable",
    "environmentReady",
  ]) {
    requireCondition(approvals?.[gate] === true, "Missing rollout prerequisite: " + gate);
  }
  requireCondition(
    environment !== "production" || approvals.productionApproved === true,
    "Explicit production approval required.",
  );
  validatePolicy(policy);
  return Object.freeze({
    environment,
    worker,
    previousVersion,
    candidateVersion,
    steps: Object.freeze([...target.steps]),
    policy: Object.freeze({ ...policy }),
  });
}
function weights(plan, percent) {
  return percent === 100
    ? [{ version: plan.candidateVersion, percent }]
    : [
        { version: plan.previousVersion, percent: 100 - percent },
        { version: plan.candidateVersion, percent },
      ];
}
export function stageWeights(plan, stageIndex) {
  requireCondition(
    Number.isSafeInteger(stageIndex) && stageIndex >= 0 && stageIndex < plan.steps.length,
    "Invalid rollout stage.",
  );
  return weights(plan, plan.steps[stageIndex]);
}
function matchesWeights(actual, expected) {
  return (
    Array.isArray(actual) &&
    actual.length === expected.length &&
    expected.every((x) => actual.some((y) => y.version === x.version && y.percent === x.percent))
  );
}
/**
 * Observations must cover only the expected candidate, after confirmed propagation.
 * Callers must independently authenticate observations and persist rollout state.
 * Missing evidence holds; explicit failures request rollback only if still safe.
 */
export function evaluateStage(plan, stageIndex, observation, nowMs) {
  const expected = stageWeights(plan, stageIndex);
  const hold = (reason) => ({ action: "hold", reason });
  const failure = (reason) =>
    observation.rollbackAvailable === true &&
    observation.schemaCompatible === true &&
    observation.assetsCompatible === true
      ? { action: "rollback", reason, weights: [{ version: plan.previousVersion, percent: 100 }] }
      : { action: "escalate", reason };
  if (
    !observation ||
    observation.worker !== plan.worker ||
    observation.environment !== plan.environment ||
    observation.version !== plan.candidateVersion ||
    !matchesWeights(observation.activeVersions, expected)
  ) {
    return hold("Deployment identity or traffic allocation is unconfirmed.");
  }
  const { windowStartMs, windowEndMs, propagatedAtMs, requests, errors, p95Ms } = observation;
  if (
    !Number.isFinite(nowMs) ||
    ![windowStartMs, windowEndMs, propagatedAtMs].every(Number.isFinite) ||
    windowStartMs < propagatedAtMs ||
    windowEndMs <= windowStartMs ||
    windowEndMs > nowMs ||
    nowMs - windowEndMs > plan.policy.maxEvidenceAgeSeconds * 1000
  ) {
    return hold("Observation is stale, invalid, or predates propagation.");
  }
  if (observation.healthOk === false || observation.assetsOk === false)
    return failure("Candidate health or asset check failed.");
  if (
    Number.isSafeInteger(requests) &&
    requests > 0 &&
    Number.isSafeInteger(errors) &&
    errors >= 0 &&
    errors <= requests &&
    errors / requests > plan.policy.maxErrorRate
  )
    return failure("Candidate error threshold exceeded.");
  if (validNumber(p95Ms, 0) && p95Ms > plan.policy.maxP95Ms)
    return failure("Candidate latency threshold exceeded.");
  if (
    observation.healthOk !== true ||
    observation.assetsOk !== true ||
    observation.rollbackAvailable !== true ||
    observation.schemaCompatible !== true ||
    observation.assetsCompatible !== true ||
    !Number.isSafeInteger(requests) ||
    requests < plan.policy.minRequests ||
    !Number.isSafeInteger(errors) ||
    errors < 0 ||
    errors > requests ||
    !validNumber(p95Ms, 0) ||
    windowEndMs - windowStartMs < plan.policy.minWindowSeconds * 1000
  ) {
    return hold("Insufficient healthy, compatible, version-attributed evidence.");
  }
  if (stageIndex === plan.steps.length - 1) return { action: "complete" };
  return {
    action: "advance",
    stageIndex: stageIndex + 1,
    weights: stageWeights(plan, stageIndex + 1),
  };
}
/** Confirm rollback actually restored the recorded version and service, not merely that a command returned. */
export function verifyRollback(plan, observation) {
  return observation?.worker === plan.worker &&
    observation.environment === plan.environment &&
    observation.version === plan.previousVersion &&
    matchesWeights(observation.activeVersions, [{ version: plan.previousVersion, percent: 100 }]) &&
    observation.healthOk === true &&
    observation.assetsOk === true
    ? { action: "recovered" }
    : { action: "escalate", reason: "Rollback recovery not confirmed." };
}
