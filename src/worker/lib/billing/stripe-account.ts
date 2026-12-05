/** An event's account field is present for Connect events, not all direct-account
 * events. Direct-account events require an account-scoped endpoint secret and
 * provider-side account verification before purchase fulfillment is enabled.
 */
export function matchesStripeSandboxAccount(account: unknown, expected: unknown): boolean {
  return (
    typeof expected === "string" &&
    /^acct_[A-Za-z0-9]+$/.test(expected) &&
    typeof account === "string" &&
    account === expected
  );
}
