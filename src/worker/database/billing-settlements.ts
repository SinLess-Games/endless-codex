import { grantPeriods } from "@/shared/billing/accounting";

// Internal trusted metering primitive. A provider call must never exceed its
// reservation. A failed call with zero billable usage settles at zero.
export async function settleBillingReservation(
  db: D1Database,
  input: { userId: string; operationId: string; actual: number; now: Date },
) {
  const { userId, operationId, actual, now } = input;
  if (
    !userId ||
    !operationId ||
    operationId.length > 128 ||
    !Number.isSafeInteger(actual) ||
    actual < 0
  )
    throw new RangeError("Invalid settlement");
  const [insert, read] = await db.batch<{ actual: number }>([
    db
      .prepare(
        `INSERT INTO billing_settlements(user_id,operation_id,actual,settled_period,created_at)
      SELECT user_id,operation_id,?,?,? FROM billing_ledger WHERE user_id=? AND operation_id=?
      ON CONFLICT(user_id,operation_id) DO NOTHING RETURNING actual`,
      )
      .bind(actual, grantPeriods(now).daily, now.getTime(), userId, operationId),
    db
      .prepare("SELECT actual FROM billing_settlements WHERE user_id=? AND operation_id=?")
      .bind(userId, operationId),
  ]);
  const row = read.results[0];
  if (!row) return null;
  if (row.actual !== actual) throw new Error("Settlement idempotency conflict");
  return { actual: row.actual, created: insert.results.length === 1 };
}
