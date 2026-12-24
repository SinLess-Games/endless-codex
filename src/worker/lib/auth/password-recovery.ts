import { z } from "zod";
import { createAuthActionTokenStore } from "@/worker/database/auth-action-tokens";
import { normalizedAuthEmail } from "@/worker/lib/auth/email-identity";
import type { createAuthEmailDelivery } from "@/worker/lib/auth/action-email";
import type { createAuthAdmissionStore } from "@/worker/database/auth-admission";

const input = z.strictObject({ email: normalizedAuthEmail });

/**
 * The request-facing caller must apply edge admission, then defer this closure
 * without awaiting it before returning the same generic response for every
 * email. Delivery errors must never surface to the browser or contain contact
 * data or secrets in error responses. Use a durable delivery policy before release.
 */
export function createPasswordRecoveryProcessor(
  binding: D1Database,
  admission: Pick<ReturnType<typeof createAuthAdmissionStore>, "consume">,
  deliver: ReturnType<typeof createAuthEmailDelivery>,
) {
  const tokens = createAuthActionTokenStore(binding);
  return async function processPasswordRecovery(raw: unknown, now: Date): Promise<void> {
    const parsed = input.safeParse(raw);
    if (!parsed.success) return;
    const { email } = parsed.data;
    if (!(await admission.consume("recoveryEmail", email, now))) return;
    const action = await tokens.issueResetForVerifiedEmail(email, now);
    if (!action) return;
    await deliver("reset_password", action.address, action.token);
  };
}
