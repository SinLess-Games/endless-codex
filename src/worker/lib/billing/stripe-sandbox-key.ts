/** Accept Stripe's standard or restricted sandbox keys, never live keys. */
export function isStripeSandboxSecretKey(value: unknown): value is string {
  return typeof value === "string" && /^(?:sk|rk)_test_[A-Za-z0-9_]+$/.test(value);
}
