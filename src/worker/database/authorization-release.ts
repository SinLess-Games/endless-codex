import type { FeatureFlagKey } from "@/shared/schemas/feature-flags";

export const campaignRelease = ["campaigns"] as const;
export const characterRelease = ["campaigns", "characters"] as const;
export const inventoryRelease = ["campaigns", "characters", "inventory"] as const;
export const staffRelease = ["adminConsole", "adminUsers"] as const;

/** Only server-owned feature keys; bind values, never interpolate them.
 * Attach to the same statement as the protected read or mutation. */
export function requireReleaseFlags(flags: readonly FeatureFlagKey[]) {
  return flags
    .map(
      () =>
        " AND (SELECT enabled FROM feature_flag_changes WHERE key = ? ORDER BY revision DESC LIMIT 1) = 1",
    )
    .join("");
}
