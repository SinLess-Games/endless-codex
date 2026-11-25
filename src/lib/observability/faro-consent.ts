import { resolveFaroBuildPolicy, type FaroBuildConfig } from "@/lib/observability/faro-config";
import type { FaroPolicy } from "@/lib/observability/faro-policy";

/**
 * Explicit consent gate for a browser telemetry adapter.
 * The SDK must be started only by the injected factory and must provide a
 * shutdown function. No consent is persisted or inferred by this module.
 */
export function createFaroConsentController(
  config: FaroBuildConfig,
  platform: "web" | "desktop",
  start: (policy: FaroPolicy) => () => void,
) {
  let consent = false;
  let stop: (() => void) | undefined;
  let active = false;

  function setConsent(next: boolean): boolean {
    if (!next) {
      consent = false;
      active = false;
      const shutdown = stop;
      stop = undefined;
      shutdown?.();
      return false;
    }

    consent = true;
    if (active) return true;
    const policy = resolveFaroBuildPolicy(config, consent, platform);
    if (!policy) return false;

    // Fail closed: do not mark the controller active if initialization fails.
    try {
      const shutdown = start(policy);
      if (typeof shutdown !== "function") return false;
      stop = shutdown;
      active = true;
      return true;
    } catch {
      return false;
    }
  }

  return {
    setConsent,
    isActive: () => active,
    dispose: () => setConsent(false),
  };
}
