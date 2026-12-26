// Approved defaults from ADR-024. These are not live offers or entitlements.
export const billingPolicy = {
  subscriptionUsdCents: { free: 0, monthly: 999, annual: 9999, lifetime: 39999 },
  dailyBaseCredits: 200,
  dailyRecurringPremiumCredits: 300,
  lifetimeCredits: 100_000,
  monthlyPremiumShards: 100,
  creditsPerUsd: 1000,
  usageMultiplierBasisPoints: 20_000,
  requestBalancePercent: 20,
  graceDays: 7,
  aiCreditPackUsdCents: [500, 1000, 2500, 5000, 10000],
  shardPacks: [
    { usdCents: 100, shards: 100 },
    { usdCents: 500, shards: 550 },
    { usdCents: 1000, shards: 1150 },
    { usdCents: 2500, shards: 3000 },
    { usdCents: 5000, shards: 6500 },
    { usdCents: 10000, shards: 14000 },
  ],
  rarityShards: {
    common: 100,
    uncommon: 250,
    rare: 500,
    epic: 1000,
    legendary: 2000,
    mythic: 5000,
  },
  adjustmentLimits: {
    aiCredits: { single: 5000, daily: 10_000, monthly: 25_000 },
    astralShards: { single: 500, daily: 1000, monthly: 2500 },
  },
  costAlertPercent: { warning: 40, elevated: 50, critical: 70 },
} as const;

export type BillingPlan = keyof typeof billingPolicy.subscriptionUsdCents;
