import type { QueryClient } from "@tanstack/react-query";
import type { CampaignSyncScope } from "@/shared/schemas/campaign-sync";

type AccountCacheBoundary = {
  environment: "production" | "development" | "test";
  apiOrigin: string;
  accountId: string;
};

export function accountSyncCacheKey(boundary: AccountCacheBoundary) {
  // Use the authenticated account ID, never a cookie or bearer token.
  if (!boundary.accountId.trim()) throw new Error("An authenticated account is required");
  return [
    "account-sync",
    1,
    boundary.environment,
    new URL(boundary.apiOrigin).origin,
    boundary.accountId,
  ] as const;
}

export function campaignSyncCacheKey(boundary: AccountCacheBoundary, scope: CampaignSyncScope) {
  const prefix = accountSyncCacheKey(boundary);
  return scope.kind === "campaign"
    ? ([...prefix, scope.campaignId, "campaign"] as const)
    : ([...prefix, scope.campaignId, "character", scope.characterId] as const);
}

export async function clearAccountSyncCache(client: QueryClient, boundary: AccountCacheBoundary) {
  const queryKey = accountSyncCacheKey(boundary);
  await client.cancelQueries({ queryKey });
  client.removeQueries({ queryKey });
}
