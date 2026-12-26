import { grantPeriods } from "@/shared/billing/accounting";

type ReservationInput = { userId: string; operationId: string; amount: number; now: Date };
type Reservation = {
  amount: number;
  dailyDelta: number;
  accumulatedDelta: number;
  purchasedDelta: number;
  dailyPeriod: string;
};

// Internal primitive only. Callers must authorize the account and refresh its
// daily allowance before use. No AI execution or HTTP route is wired here.
export function createBillingReservationStore(db: D1Database) {
  return {
    async reserve(input: ReservationInput): Promise<(Reservation & { created: boolean }) | null> {
      const { userId, operationId, amount, now } = input;
      if (
        !userId ||
        !operationId ||
        operationId.length > 128 ||
        !Number.isSafeInteger(amount) ||
        amount < 1
      )
        throw new RangeError("Invalid reservation");
      const period = grantPeriods(now).daily;
      // The INSERT and its debit trigger are one transaction. Conflict retries
      // return the original allocation, never authorize a second AI execution.
      const [insert, result] = await db.batch<Reservation>([
        db
          .prepare(
            `
          INSERT INTO billing_ledger
            (user_id,operation_id,kind,amount,daily_delta,accumulated_delta,purchased_delta,daily_period,created_at)
          SELECT user_id,?, 'reservation',?,
            -min(daily,?),
            -min(max(0,accumulated),?-min(daily,?)),
            -( ?-min(daily,?)-min(max(0,accumulated),?-min(daily,?))),
            daily_period,?
          FROM billing_wallets
          WHERE user_id=? AND restricted=0 AND daily_period=?
            AND ? <= (daily+max(0,accumulated)+max(0,purchased))/5
          ON CONFLICT(user_id,operation_id) DO NOTHING RETURNING amount
        `,
          )
          .bind(
            operationId,
            amount,
            amount,
            amount,
            amount,
            amount,
            amount,
            amount,
            amount,
            now.getTime(),
            userId,
            period,
            amount,
          ),
        db
          .prepare(
            `
          SELECT amount,daily_delta AS dailyDelta,accumulated_delta AS accumulatedDelta,
            purchased_delta AS purchasedDelta,daily_period AS dailyPeriod
          FROM billing_ledger WHERE user_id=? AND operation_id=?
        `,
          )
          .bind(userId, operationId),
      ]);
      const reservation = result.results[0];
      if (!reservation) return null;
      if (reservation.amount !== amount) throw new Error("Reservation idempotency conflict");
      return { ...reservation, created: insert.results.length === 1 };
    },
  };
}
