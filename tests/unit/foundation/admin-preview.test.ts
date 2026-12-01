import { describe, expect, it } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { defaultFeatureFlag } from "@/shared/schemas/feature-flags";
import {
  adminReleaseKeys,
  adminSectionEnabled,
  adminSectionFlags,
  adminRequirements,
  adminRowsSchema,
  applyPreviewFlagChange,
  initialAdminFlags,
  type OptionalAdminSection,
} from "@/ui/admin/admin-preview-model";
import { clearPrivateCache, privateReadOptions } from "@/ui/data/private-cache";

describe("administration release and audit preview", () => {
  it("defaults each module off independently and retains release and audit controls", () => {
    const state = initialAdminFlags();
    expect(adminReleaseKeys).toHaveLength(12);
    expect(new Set(adminReleaseKeys).size).toBe(12);
    for (const section of Object.keys(adminSectionFlags) as OptionalAdminSection[]) {
      expect(adminSectionEnabled(section, state.flags)).toBe(false);
      const enabled = [{ ...defaultFeatureFlag(adminSectionFlags[section]), enabled: true }];
      expect(adminSectionEnabled(section, enabled)).toBe(true);
      expect(adminSectionEnabled("invalid", enabled)).toBe(false);
      expect(adminSectionEnabled("flags", enabled)).toBe(true);
      expect(adminSectionEnabled("audit", enabled)).toBe(true);
      expect(
        adminSectionEnabled(section, [{ ...defaultFeatureFlag("billing"), enabled: true }]),
      ).toBe(false);
    }
  });
  it("requires a valid reason and exact revision and records only accepted changes", () => {
    const start = initialAdminFlags();
    const change = {
      key: "adminUsers",
      enabled: true,
      expectedRevision: 0,
      reason: "  rollout review  ",
    };
    expect(applyPreviewFlagChange(start, { ...change, reason: " " }, 1)).toBeNull();
    expect(applyPreviewFlagChange(start, { ...change, actorId: "admin" }, 1)).toBeNull();
    const next = applyPreviewFlagChange(start, change, 123)!;
    expect(next.audit).toEqual([
      { key: "adminUsers", enabled: true, revision: 1, reason: "rollout review", at: 123 },
    ]);
    expect(adminSectionEnabled("users", next.flags)).toBe(true);
    expect(adminSectionEnabled("billing", next.flags)).toBe(false);
    expect(applyPreviewFlagChange(next, change, 124)).toBeNull();
    expect(applyPreviewFlagChange(next, { ...change, expectedRevision: 1 }, 124)).toBeNull();
    const rollback = applyPreviewFlagChange(
      next,
      { ...change, enabled: false, expectedRevision: 1 },
      125,
    )!;
    expect(rollback.audit).toHaveLength(2);
    expect(rollback.audit[1]?.revision).toBe(2);
    expect(adminSectionEnabled("users", rollback.flags)).toBe(false);
    expect(start.audit).toEqual([]);
  });
  it("bounds the simulated ledger without dropping recorded revisions", () => {
    let state = initialAdminFlags();
    for (let i = 0; i < 100; i++) {
      state = applyPreviewFlagChange(
        state,
        { key: "adminUsers", enabled: i % 2 === 0, expectedRevision: i, reason: "test" },
        i,
      )!;
    }
    expect(state.audit).toHaveLength(100);
    expect(
      applyPreviewFlagChange(
        state,
        { key: "adminUsers", enabled: true, expectedRevision: 100, reason: "test" },
        100,
      ),
    ).toBeNull();
  });
  it("validates and isolates cached local checklists by scope and section", async () => {
    const client = new QueryClient();
    const scope = {
      accountId: "00000000-0000-4000-8000-000000000001",
      sessionEpoch: "00000000-0000-4000-8000-000000000002",
      campaignId: null,
    };
    try {
      const users = privateReadOptions(scope, "admin-users", adminRowsSchema, async () =>
        adminRequirements("users"),
      );
      const billing = privateReadOptions(scope, "admin-billing", adminRowsSchema, async () =>
        adminRequirements("billing"),
      );
      await client.fetchQuery(users);
      await client.fetchQuery(billing);
      expect(client.getQueryData(users.queryKey)).toEqual(adminRequirements("users"));
      expect(client.getQueryData(billing.queryKey)).toEqual(adminRequirements("billing"));
      expect(
        client.getQueryData(
          privateReadOptions(
            { ...scope, sessionEpoch: scope.accountId },
            "admin-users",
            adminRowsSchema,
            async () => [],
          ).queryKey,
        ),
      ).toBeUndefined();
      client.removeQueries({ queryKey: users.queryKey, exact: true });
      expect(client.getQueryData(users.queryKey)).toBeUndefined();
      expect(client.getQueryData(billing.queryKey)).toBeDefined();
      await clearPrivateCache(client);
      expect(client.getQueryData(billing.queryKey)).toBeUndefined();
    } finally {
      client.clear();
    }
  });
});
