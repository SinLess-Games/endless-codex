import type {
  FeatureFlagChange,
  FeatureFlagKey,
  FeatureFlagState,
} from "@/shared/schemas/feature-flags";

/** Internal persistence port, not a transport or authorization interface. */
export interface FeatureFlagRepository {
  read(key: FeatureFlagKey): Promise<FeatureFlagState>;
  // actorId must be derived from a trusted, authorized server session by a
  // future use case. Never populate it from a client DTO.
  append(change: FeatureFlagChange, actorId: string): Promise<FeatureFlagState | null>;
}
