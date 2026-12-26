-- Read-only operator view of immutable Stripe sandbox invoice review records.
SELECT
  invoice_id,
  subscription_id,
  user_id,
  account_id,
  payment_intent_id,
  plan,
  usd_cents,
  strftime('%Y-%m-%dT%H:%M:%fZ', period_start / 1000.0, 'unixepoch') AS period_start_utc,
  strftime('%Y-%m-%dT%H:%M:%fZ', period_end / 1000.0, 'unixepoch') AS period_end_utc,
  strftime('%Y-%m-%dT%H:%M:%fZ', paid_at / 1000.0, 'unixepoch') AS payment_utc,
  strftime('%Y-%m-%dT%H:%M:%fZ', observed_at / 1000.0, 'unixepoch') AS queued_utc,
  reason
FROM stripe_sandbox_expired_invoice_reviews r
WHERE NOT EXISTS (SELECT 1 FROM stripe_sandbox_expired_invoice_resolutions x WHERE x.invoice_id=r.invoice_id)
ORDER BY observed_at, invoice_id
LIMIT 100;
