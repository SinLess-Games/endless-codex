import { SERVICE_NAME } from "@/shared/constants/application";
import type { AppEnvironment } from "@/worker/config/environment";
import { consoleSink, type LogSink } from "@/worker/lib/observability/logger";

import { BILLING_REVIEW_QUEUED_EVENT } from "@/shared/schemas/otlp";
import { createQueueOtlpAdmission } from "./otlp-queue";
import { encodeBillingReviewWarning } from "./request-measurements";
import { createDeadline } from "@/worker/lib/request/deadline";

export { BILLING_REVIEW_QUEUED_EVENT };

export function scheduleSandboxBillingReviewWarning(
  env: unknown,
  ctx: Pick<ExecutionContext, "waitUntil"> | undefined,
  environment: AppEnvironment,
): void {
  if (!ctx || (environment !== "development" && environment !== "test")) return;
  try {
    const admission = createQueueOtlpAdmission(env, "logs", true);
    if (!admission) return;
    const deadline = createDeadline(2000);
    const payload = encodeBillingReviewWarning(environment);
    const enqueue = async () => {
      try {
        if ((await admission("logs", payload, deadline)) !== "accepted")
          console.warn({ event: "otlp.billing_review_warning", outcome: "unavailable" });
      } catch {
        console.warn({ event: "otlp.billing_review_warning", outcome: "unavailable" });
      } finally {
        deadline.dispose();
      }
    };
    // Keep review acknowledgement independent from the operational hint.
    ctx.waitUntil(enqueue().catch(() => undefined));
  } catch {
    // A missing binding or an inactive execution context is not a billing failure.
  }
}

/** An operational hint only. The review record in D1 is authoritative.
 * This emitter does not accept request details, customer data, or invoice data.
 */
export function emitSandboxBillingReviewQueued(
  environment: AppEnvironment,
  sink: LogSink = consoleSink,
): void {
  if (environment !== "development" && environment !== "test") return;
  try {
    const delivery = sink(
      Object.freeze({
        service: SERVICE_NAME,
        "service.name": SERVICE_NAME,
        environment,
        event: BILLING_REVIEW_QUEUED_EVENT,
        level: "warn",
        severityNumber: 13,
        timestamp: new Date().toISOString(),
      }),
    );
    if (delivery) void Promise.resolve(delivery).catch(() => undefined);
  } catch {
    // Missing telemetry must not turn a committed review into a Stripe retry.
  }
}
