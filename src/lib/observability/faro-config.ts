import { resolveFaroPolicy, type FaroPolicy } from "@/lib/observability/faro-policy";

/** Public build fields only. No SDK initialization, storage or network activity. */
export interface FaroBuildConfig {
  readonly VITE_FARO_ENABLED?: unknown;
  readonly VITE_FARO_URL?: unknown;
  readonly VITE_FARO_ENVIRONMENT?: unknown;
  readonly MODE?: unknown;
}

export function resolveFaroBuildPolicy(
  config: FaroBuildConfig,
  consent: boolean,
  platform: "web" | "desktop",
): FaroPolicy | null {
  const configured = config.VITE_FARO_ENVIRONMENT;
  const environment = configured === undefined || configured === "" ? config.MODE : configured;
  if (
    environment !== "development" &&
    environment !== "test" &&
    environment !== "staging" &&
    environment !== "production"
  ) {
    return null;
  }

  return resolveFaroPolicy({
    enabled: config.VITE_FARO_ENABLED,
    url: config.VITE_FARO_URL,
    environment,
    consent,
    platform,
  });
}
