import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { campaignSyncCacheKey, clearAccountSyncCache } from "@/ui/lib/campaign-sync-cache";

describe("campaign synchronization cache", () => {
  it("separates accounts, deployments, campaigns, and characters, and removes only the signed-out account", async () => {
    const boundary = {
      environment: "development",
      apiOrigin: "https://dev.example.test/api",
      accountId: "one",
    } as const;
    const scope = {
      kind: "character",
      campaignId: "campaign-a",
      characterId: "character-a",
    } as const;
    const key = campaignSyncCacheKey(boundary, scope);
    const sameAccount = [
      campaignSyncCacheKey(boundary, { ...scope, campaignId: "campaign-b" }),
      campaignSyncCacheKey(boundary, { ...scope, characterId: "character-b" }),
      campaignSyncCacheKey(boundary, { kind: "campaign", campaignId: "campaign-a" }),
    ];
    const unrelated = [
      campaignSyncCacheKey({ ...boundary, accountId: "two" }, scope),
      campaignSyncCacheKey({ ...boundary, apiOrigin: "https://alt.example.test" }, scope),
      campaignSyncCacheKey({ ...boundary, environment: "test" }, scope),
      ["public-health"],
    ];
    expect(
      new Set([key, ...sameAccount, ...unrelated].map((entry) => JSON.stringify(entry))).size,
    ).toBe(8);
    const query = new QueryClient();
    for (const queryKey of [key, ...sameAccount, ...unrelated])
      query.setQueryData(queryKey, "cached");
    const pending = query
      .fetchQuery({
        queryKey: key,
        queryFn: ({ signal }) =>
          new Promise<string>((_, reject) => {
            signal.addEventListener("abort", () => reject(new Error("closed")), { once: true });
          }),
      })
      .catch(() => undefined);
    await clearAccountSyncCache(query, boundary);
    await pending;

    for (const queryKey of [key, ...sameAccount])
      expect(query.getQueryData(queryKey)).toBeUndefined();
    for (const queryKey of unrelated) expect(query.getQueryData(queryKey)).toBe("cached");
    expect(() => campaignSyncCacheKey({ ...boundary, accountId: "" }, scope)).toThrow();
  });
});
