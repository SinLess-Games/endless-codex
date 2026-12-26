import { grantPeriods } from "@/shared/billing/accounting";
import {
  billingGrantPolicySchema,
  defaultBillingGrantPolicy,
  type BillingGrantPolicy,
} from "@/shared/schemas/billing-policy";

// Internal operation: trusted time, account and policy only. No catch-up for
// missed premium periods yet; that requires verified entitlement history.
export async function refreshBillingGrants(
  db: D1Database,
  userId: string,
  now: Date,
  configuration: Readonly<BillingGrantPolicy> = defaultBillingGrantPolicy,
) {
  const policy = billingGrantPolicySchema.parse(configuration);
  const period = grantPeriods(now);
  const stamp = now.getTime();
  return db.batch([
    db
      .prepare(
        "INSERT INTO billing_wallets(user_id,daily_period) VALUES (?,'') ON CONFLICT(user_id) DO NOTHING",
      )
      .bind(userId),
    db
      .prepare(
        `INSERT INTO billing_grants(user_id,kind,period,amount,created_at)
      SELECT user_id,'daily',?,?,? FROM billing_wallets WHERE user_id=? AND daily_period<?
      ON CONFLICT DO NOTHING`,
      )
      .bind(period.daily, policy.dailyBaseCredits, stamp, userId, period.daily),
    db
      .prepare(
        `INSERT INTO billing_grants(user_id,kind,period,amount,created_at)
      SELECT w.user_id,'premium-daily',?,?,? FROM billing_wallets w JOIN billing_entitlements e ON e.user_id=w.user_id
      WHERE w.user_id=? AND w.daily_period=? AND e.plan IN ('monthly','annual') AND e.paid_until>? AND e.grace_until IS NULL
      ON CONFLICT DO NOTHING`,
      )
      .bind(period.daily, policy.dailyRecurringPremiumCredits, stamp, userId, period.daily, stamp),
    db
      .prepare(
        `INSERT INTO billing_grants(user_id,kind,period,amount,created_at)
      SELECT w.user_id,'premium-monthly',?,?,? FROM billing_wallets w JOIN billing_entitlements e ON e.user_id=w.user_id
      WHERE w.user_id=? AND w.daily_period=? AND (e.plan='lifetime' OR (e.plan IN ('monthly','annual') AND e.paid_until>? AND e.grace_until IS NULL))
      ON CONFLICT DO NOTHING`,
      )
      .bind(period.monthly, policy.monthlyPremiumShards, stamp, userId, period.daily, stamp),
  ]);
}
