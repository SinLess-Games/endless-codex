/** Durable sandbox event inbox. An event is *not* marked fulfilled here.
 * A future verified checkout intent must link provider IDs to a wallet before
 * any credits can be granted. All retries retain the same event digest.
 */
export async function recordSandboxStripeEvent(
  db: D1Database,
  input: {
    eventId: string;
    eventType: string;
    objectId: string;
    digest: string;
    createdAt: number;
  },
) {
  const { eventId, eventType, objectId, digest, createdAt } = input;
  const [insert, read] = await db.batch<{
    eventId: string;
    digest: string;
    eventType: string;
    objectId: string;
  }>([
    db
      .prepare(
        `INSERT INTO stripe_sandbox_events(event_id,event_type,object_id,digest,created_at)
      VALUES (?,?,?,?,?) ON CONFLICT(event_id) DO NOTHING RETURNING event_id AS eventId`,
      )
      .bind(eventId, eventType, objectId, digest, createdAt),
    db
      .prepare(
        `SELECT event_id AS eventId,digest,event_type AS eventType,object_id AS objectId
      FROM stripe_sandbox_events WHERE event_id=?`,
      )
      .bind(eventId),
  ]);
  const stored = read.results[0];
  if (
    !stored ||
    stored.digest !== digest ||
    stored.eventType !== eventType ||
    stored.objectId !== objectId
  )
    throw new Error("Stripe event identity conflict");
  return { created: insert.results.length === 1 };
}
