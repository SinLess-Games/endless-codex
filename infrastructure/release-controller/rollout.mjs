import { currentStable, currentWeights, setTraffic, uploadCandidate } from "./cloudflare.mjs";

// Caller owns a durable, exclusive release record. Never automatically migrate
// a database or assume changed assets are compatible with a previous version.
export async function executeApprovedRollout({
  api,
  files,
  config,
  commit,
  compatibility,
  record,
  probe,
  upload = uploadCandidate,
}) {
  if (compatibility?.schema !== true || compatibility?.assets !== true)
    throw new Error("Release compatibility not independently established.");
  const previous = await currentStable(api);
  await record({ phase: "uploading", previous, commit });
  const candidate = await upload(api, files, config, commit);
  await record({ phase: "uploaded", previous, candidate, commit });
  try {
    for (const percent of [0, 10, 25, 50, 100]) {
      const weights =
        percent === 100
          ? [{ version: candidate, percent: 100 }]
          : [
              { version: previous, percent: 100 - percent },
              { version: candidate, percent },
            ];
      await record({ phase: "changing_traffic", previous, candidate, percent, commit });
      await setTraffic(api, weights);
      // Probes must independently verify version attribution, asset bytes,
      // schema, minimum request/window evidence, and approved health thresholds.
      const health = await probe(candidate, percent);
      if (percent < 100 && (await probe(previous, percent))?.verified !== true)
        throw new Error("Previous version unhealthy.");
      if (health?.verified !== true)
        throw new Error("Candidate health evidence unavailable or failed.");
    }
    await record({ phase: "complete", previous, candidate, commit });
    return { candidate, previous };
  } catch {
    await record({ phase: "rolling_back", previous, candidate, commit });
    await rollbackOwned({ api, previous, candidate, commit, record, probe });
    throw new Error("Candidate rejected; prior version restored.");
  }
}

// Recovery never resumes forward traffic. Refuse to overwrite an externally
// changed deployment, and verify the previously accepted version after restore.
export async function rollbackOwned({ api, previous, candidate, commit, record, probe }) {
  const weights = await currentWeights(api);
  if (!weights.every((entry) => entry.version === previous || entry.version === candidate)) {
    await record({ phase: "rollback_unverified", previous, candidate, commit });
    throw new Error("Unrecognized deployment; manual recovery required.");
  }
  if (!(weights.length === 1 && weights[0].version === previous && weights[0].percent === 100))
    await setTraffic(api, [{ version: previous, percent: 100 }]);
  if ((await probe(previous, 100))?.verified !== true) {
    await record({ phase: "rollback_unverified", previous, candidate, commit });
    throw new Error("Rollback could not be verified.");
  }
  await record({ phase: "rolled_back", previous, candidate, commit });
}
