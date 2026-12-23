import { compareCompatibility, compatibilityManifest } from "./compatibility.mjs";
import { executeApprovedRollout } from "./rollout.mjs";
import { currentStable } from "./cloudflare.mjs";

// The baseline is controller-owned, provisioned only from independently
// verified production evidence. A workflow artifact cannot populate it.
export async function executeIfCompatible({
  baseline,
  candidate,
  api,
  files,
  config,
  approval,
  claimRelease,
  record,
  probe,
  rollout = executeApprovedRollout,
}) {
  if (!baseline || typeof baseline.version !== "string" || !baseline.manifest)
    return { status: "waiting_verified_baseline" };
  if (!candidate || candidate.status !== "waiting_owner_approval") return { status: "waiting_ci" };
  if ((await currentStable(api)) !== baseline.version) return { status: "live_baseline_mismatch" };
  const compatibility = compareCompatibility(baseline.manifest, compatibilityManifest(files));
  if (!compatibility.schema || !compatibility.assets)
    return { status: "waiting_compatibility_review", compatibility };
  if ((await probe(baseline.version, 100))?.verified !== true)
    return { status: "stable_health_unverified" };
  // This callback must consume the verified owner signature and acquire
  // durable exclusive ownership atomically, before any provider mutation.
  await claimRelease(approval);
  const release = await rollout({
    api,
    files,
    config,
    commit: candidate.commit,
    compatibility,
    record,
    probe,
  });
  return { status: "complete", ...release };
}
