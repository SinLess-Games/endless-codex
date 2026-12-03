import {
  createAuthActionTokenStore,
  type AuthActionPurpose,
} from "@/worker/database/auth-action-tokens";
import type { createAuthEmailDelivery } from "./action-email";

/**
 * Trusted server-side bridge. Callers must authorize the account and enforce
 * purpose-specific abuse limits before calling. The recipient comes from D1,
 * never from the initiating HTTP request. No raw token is returned or logged.
 */
export function createAccountEmailService(
  db: D1Database,
  deliver: ReturnType<typeof createAuthEmailDelivery>,
) {
  const tokens = createAuthActionTokenStore(db);
  return {
    async issueForAuthorizedAccount(userId: string, purpose: AuthActionPurpose, now: Date) {
      const action = await tokens.issueForContact(userId, purpose, now);
      if (!action) return { status: "not_eligible" } as const;
      const receipt = await deliver(purpose, action.address, action.token);
      return { status: "accepted", providerId: receipt.providerId } as const;
    },
  };
}
