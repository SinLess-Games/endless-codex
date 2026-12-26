import { authenticated, eligible, sessionArgs } from "@/worker/database/authorization";

/** Server-authenticated checkout ownership evidence, not a fulfillment action.
 * Never create these records from Stripe webhook metadata or client-provided IDs.
 * Checkout creation must bind the logged-in user to a server-chosen price.
 */
export async function recordStripeCheckoutIntent(
  db: D1Database,
  input: {
    checkoutSessionId: string;
    userId: string;
    kind: "credits" | "shards" | "lifetime" | "monthly" | "annual";
    usdCents: number;
    createdAt: number;
  },
) {
  const { checkoutSessionId, userId, kind, usdCents, createdAt } = input;
  if (
    !/^cs_test_[A-Za-z0-9_]{4,120}$/.test(checkoutSessionId) ||
    !userId ||
    userId.length > 128 ||
    !Number.isSafeInteger(usdCents) ||
    usdCents <= 0 ||
    !Number.isSafeInteger(createdAt) ||
    createdAt <= 0
  )
    throw new RangeError("Invalid sandbox checkout intent");
  const [insert, read] = await db.batch<{
    checkoutSessionId: string;
    userId: string;
    kind: string;
    usdCents: number;
  }>([
    db
      .prepare(
        `INSERT INTO stripe_sandbox_checkout_intents(session_id,user_id,kind,usd_cents,created_at)
      VALUES (?,?,?,?,?) ON CONFLICT(session_id) DO NOTHING RETURNING session_id AS checkoutSessionId`,
      )
      .bind(checkoutSessionId, userId, kind, usdCents, createdAt),
    db
      .prepare(
        `SELECT session_id AS checkoutSessionId,user_id AS userId,kind,usd_cents AS usdCents
      FROM stripe_sandbox_checkout_intents WHERE session_id=?`,
      )
      .bind(checkoutSessionId),
  ]);
  const row = read.results[0];
  if (!row || row.userId !== userId || row.kind !== kind || row.usdCents !== usdCents)
    throw new Error("Sandbox checkout ownership conflict");
  return { created: insert.results.length === 1 };
}

/** Recheck session eligibility in the same statement that records ownership. */
export async function recordSignedInStripeCheckoutIntent(
  db: D1Database,
  input: {
    checkoutSessionId: string;
    userId: string;
    kind: "credits" | "shards" | "lifetime" | "monthly" | "annual";
    usdCents: number;
    sessionToken: string;
    now: Date;
  },
) {
  const { checkoutSessionId, userId, kind, usdCents, sessionToken, now } = input;
  const session = await sessionArgs(sessionToken, now);
  if (
    !session ||
    !/^cs_test_[A-Za-z0-9_]{4,120}$/.test(checkoutSessionId) ||
    !userId ||
    userId.length > 128 ||
    !Number.isSafeInteger(usdCents) ||
    usdCents <= 0
  )
    return false;
  const saved = await db
    .withSession("first-primary")
    .prepare(
      "INSERT INTO stripe_sandbox_checkout_intents(session_id,user_id,kind,usd_cents,created_at)" +
        " SELECT ?,s.user_id,?,?,?" +
        authenticated +
        eligible +
        " AND s.user_id=?" +
        " ON CONFLICT(session_id) DO NOTHING RETURNING session_id",
    )
    .bind(checkoutSessionId, kind, usdCents, session[1], ...session, userId)
    .first();
  return saved !== null;
}
