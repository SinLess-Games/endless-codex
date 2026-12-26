import { approvedCheckoutPrice } from "@/worker/lib/billing/stripe-checkout";

/** Call only with a Stripe Checkout Session fetched independently using the
 * sandbox secret key and confirmed to belong to the configured Stripe account.
 */
export async function recordSandboxSubscriptionOwnership(
  db: D1Database,
  input: {
    subscriptionId: string;
    customerId: string;
    checkoutSessionId: string;
    userId: string;
    plan: "monthly" | "annual";
    usdCents: number;
    createdAt: number;
  },
) {
  const { subscriptionId, customerId, checkoutSessionId, userId, plan, usdCents, createdAt } =
    input;
  if (
    !/^sub_[A-Za-z0-9_]{4,120}$/.test(subscriptionId) ||
    !/^cus_[A-Za-z0-9_]{4,120}$/.test(customerId) ||
    !/^cs_test_[A-Za-z0-9_]{4,120}$/.test(checkoutSessionId) ||
    !userId ||
    userId.length > 128 ||
    !approvedCheckoutPrice(plan, usdCents) ||
    !Number.isSafeInteger(createdAt) ||
    createdAt <= 0
  )
    throw new RangeError("Invalid subscription ownership evidence");
  const [insert, read] = await db.batch<{
    subscriptionId: string;
    customerId: string;
    checkoutSessionId: string;
    userId: string;
    plan: string;
    usdCents: number;
  }>([
    db
      .prepare(
        `INSERT INTO stripe_sandbox_subscription_ownership(subscription_id,customer_id,checkout_session_id,user_id,plan,usd_cents,created_at)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(subscription_id) DO NOTHING RETURNING subscription_id AS subscriptionId`,
      )
      .bind(subscriptionId, customerId, checkoutSessionId, userId, plan, usdCents, createdAt),
    db
      .prepare(
        `SELECT subscription_id AS subscriptionId,customer_id AS customerId,checkout_session_id AS checkoutSessionId,
      user_id AS userId,plan,usd_cents AS usdCents FROM stripe_sandbox_subscription_ownership WHERE subscription_id=?`,
      )
      .bind(subscriptionId),
  ]);
  const row = read.results[0];
  if (
    !row ||
    row.subscriptionId !== subscriptionId ||
    row.customerId !== customerId ||
    row.checkoutSessionId !== checkoutSessionId ||
    row.userId !== userId ||
    row.plan !== plan ||
    row.usdCents !== usdCents
  )
    throw new Error("Sandbox subscription ownership conflict");
  return { created: insert.results.length === 1 };
}
