import { describe, expect, it } from "vitest";
import { matchesStripeSandboxAccount } from "@/worker/lib/billing/stripe-account";

describe("Stripe sandbox account admission", () => {
  it("matches only the exact configured account", () => {
    expect(matchesStripeSandboxAccount("acct_123abc", "acct_123abc")).toBe(true);
    expect(matchesStripeSandboxAccount("acct_other", "acct_123abc")).toBe(false);
    expect(matchesStripeSandboxAccount(undefined, "acct_123abc")).toBe(false);
    expect(matchesStripeSandboxAccount("acct_123abc", undefined)).toBe(false);
  });
});
