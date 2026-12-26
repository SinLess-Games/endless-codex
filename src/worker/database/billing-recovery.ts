import { planRecovery, type Entitlement } from "@/shared/billing/subscription-lifecycle";
import {
  billingGrantPolicySchema,
  defaultBillingGrantPolicy,
  type BillingGrantPolicy,
} from "@/shared/schemas/billing-policy";

type RecoveryInput = {
  eventId: string;
  userId: string;
  previousPaidUntil: number;
  recoveredAt: number;
  newPaidUntil: number;
};

// Only for authenticated, ownership-verified provider events. No public route.
// Event evidence, entitlement transition and all recovered grants commit together.
export async function recoverBillingSubscription(
  db: D1Database,
  input: RecoveryInput,
  configuration: Readonly<BillingGrantPolicy> = defaultBillingGrantPolicy,
) {
  const { eventId, userId, previousPaidUntil, recoveredAt, newPaidUntil } = input;
  if (!eventId || eventId.length > 128 || !userId)
    throw new RangeError("Invalid recovery identity");
  const policy = billingGrantPolicySchema.parse(configuration);
  const planned = planRecovery(
    {
      plan: "monthly",
      paidUntil: previousPaidUntil,
      graceUntil: previousPaidUntil + 604800000,
    } satisfies Entitlement,
    recoveredAt,
    newPaidUntil,
  );
  const statements = [
    db
      .prepare(
        "INSERT INTO billing_wallets(user_id,daily_period) VALUES (?,'') ON CONFLICT(user_id) DO NOTHING",
      )
      .bind(userId),
    db
      .prepare(
        `INSERT INTO billing_recoveries(event_id,user_id,previous_paid_until,recovered_at,new_paid_until,daily_amount,monthly_amount)
      VALUES (?,?,?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING RETURNING event_id`,
      )
      .bind(
        eventId,
        userId,
        previousPaidUntil,
        recoveredAt,
        newPaidUntil,
        policy.dailyRecurringPremiumCredits,
        policy.monthlyPremiumShards,
      ),
  ];
  // On replay, use the persisted grant amounts, never a changed configuration.
  for (const [kind, periods] of [
    ["premium-daily", planned.dailyPeriods],
    ["premium-monthly", planned.monthlyPeriods],
  ] as const) {
    for (const period of periods) {
      statements.push(
        db
          .prepare(
            `INSERT INTO billing_grants(user_id,kind,period,amount,created_at)
        SELECT user_id,?,?,CASE WHEN ?='premium-daily' THEN daily_amount ELSE monthly_amount END,recovered_at
        FROM billing_recoveries WHERE event_id=? AND user_id=? AND previous_paid_until=? AND recovered_at=? AND new_paid_until=?
        ON CONFLICT DO NOTHING`,
          )
          .bind(kind, period, kind, eventId, userId, previousPaidUntil, recoveredAt, newPaidUntil),
      );
    }
  }
  statements.push(
    db
      .prepare(
        "SELECT event_id FROM billing_recoveries WHERE event_id=? AND user_id=? AND previous_paid_until=? AND recovered_at=? AND new_paid_until=?",
      )
      .bind(eventId, userId, previousPaidUntil, recoveredAt, newPaidUntil),
  );
  const results = await db.batch(statements);
  if (!results.at(-1)?.results.length) throw new Error("Recovery event idempotency conflict");
  return { created: results[1].results.length === 1 };
}
