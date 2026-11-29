import { describe, expect, it } from "vitest";
import {
  defaultFeatureFlag,
  featureFlagChangeSchema,
  featureFlagKeys,
  featureFlagLabels,
  isFeatureEnabled,
} from "@/shared/schemas/feature-flags";

describe("feature flag release gates", () => {
  it("has unique named flags with disabled defaults", () => {
    expect(new Set(featureFlagKeys).size).toBe(featureFlagKeys.length);
    for (const key of featureFlagKeys) {
      expect(featureFlagLabels[key]).toBeTruthy();
      expect(defaultFeatureFlag(key)).toEqual({ key, enabled: false, revision: 0 });
      expect(isFeatureEnabled(defaultFeatureFlag(key), true)).toBe(false);
    }
  });
  it("cannot enable an unavailable or unauthorized capability", () => {
    const enabled = { ...defaultFeatureFlag("billing"), enabled: true };
    expect(isFeatureEnabled(enabled, false)).toBe(false);
    expect(isFeatureEnabled(null, true)).toBe(false);
    expect(isFeatureEnabled(enabled, true)).toBe(true);
  });
  it("rejects unknown keys, untrusted actor fields, wrong types and invalid revisions or reasons", () => {
    const input = { key: "billing", enabled: true, expectedRevision: 0, reason: "  test  " };
    expect(featureFlagChangeSchema.parse(input).reason).toBe("test");
    for (const invalid of [
      { ...input, key: "__proto__" },
      { ...input, actorId: "admin" },
      { ...input, enabled: "true" },
      { ...input, expectedRevision: -1 },
      { ...input, expectedRevision: 2147483647 },
      { ...input, reason: " " },
      { ...input, reason: "x".repeat(501) },
    ])
      expect(featureFlagChangeSchema.safeParse(invalid).success).toBe(false);
  });
});
