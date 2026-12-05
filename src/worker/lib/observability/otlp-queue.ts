import { z } from "zod";
import { readWorkerConfig } from "@/worker/config/environment";
import { MAX_OTLP_BODY_BYTES, otlpSignalSchema, type OtlpSignal } from "@/shared/schemas/otlp";
import {
  createValidatedOtlpAdmission,
  validateOtlpPayload,
} from "@/worker/lib/observability/otlp-validation";
import {
  deliverOtlp,
  readOtlpDeliveryConfig,
  MAX_RETRY_DELAY_SECONDS,
} from "@/worker/lib/observability/otlp-delivery";
import type { OtlpAdmission } from "@/worker/routes/otlp";

export const OTLP_QUEUE_NAME = "endless-codex-otlp";
export const DEV_OTLP_QUEUE_NAME = "endless-codex-otlp-dev";
const MAX_QUEUE_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_BASE64 = Math.ceil(MAX_OTLP_BODY_BYTES / 3) * 4;

const envelopeSchema = z.strictObject({
  version: z.literal(1),
  signal: otlpSignalSchema,
  acceptedAt: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  payload: z
    .string()
    .min(4)
    .max(MAX_BASE64)
    .regex(/^[A-Za-z0-9+/]+={0,2}$/),
});
type Envelope = z.infer<typeof envelopeSchema>;
type Producer = { send(body: Envelope, options: { contentType: "json" }): Promise<unknown> };
type QueueMessage = Pick<Message<unknown>, "body" | "attempts" | "ack" | "retry">;
type QueueBatch = Pick<MessageBatch<unknown>, "queue"> & { messages: readonly QueueMessage[] };
type Diagnostic =
  | "invalid"
  | "expired"
  | "unavailable"
  | "disabled"
  | "partial"
  | "ambiguous"
  | "rejected"
  | "retry";
type DiagnosticDetails = { signal: OtlpSignal; status?: number };
type Sink = (outcome: Diagnostic, details?: DiagnosticDetails) => void;

function encode(payload: Uint8Array): string {
  let binary = "";
  for (const byte of payload) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decode(envelope: Envelope): Uint8Array | undefined {
  try {
    const binary = atob(envelope.payload);
    if (!binary.length || binary.length > MAX_OTLP_BODY_BYTES || btoa(binary) !== envelope.payload)
      return undefined;
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return undefined;
  }
}

// The binding is declared in Wrangler; deployment and exporter activation
// remain separate. Missing runtime configuration still fails closed.
export function createQueueOtlpAdmission(
  env: unknown,
  signal: OtlpSignal,
  allowInternalBillingReview = false,
): OtlpAdmission | undefined {
  const config = readOtlpDeliveryConfig(env);
  if (!config?.signals[signal]) return undefined;
  const queue = (env as { OTLP_QUEUE?: Producer }).OTLP_QUEUE;
  if (typeof queue?.send !== "function") return undefined;
  const environment = readWorkerConfig(env).environment;
  return createValidatedOtlpAdmission(
    async (actual, payload, deadline) => {
      if (actual !== signal) throw new Error("OTLP signal mismatch");
      deadline.throwIfAborted();
      await queue.send(
        { version: 1, signal, acceptedAt: Date.now(), payload: encode(payload) },
        { contentType: "json" },
      );
    },
    environment,
    allowInternalBillingReview,
  );
}

const defaultSink: Sink = (outcome, details) => {
  // Fixed operational event only; never log payloads, IDs, URLs or error text.
  console.warn({ event: "otlp.delivery", outcome, ...details });
};

export async function consumeOtlpBatch(
  batch: QueueBatch,
  env: unknown,
  send: typeof fetch = fetch,
  sink: Sink = defaultSink,
): Promise<void> {
  const environment = readWorkerConfig(env).environment;
  const developmentQueue =
    batch.queue === DEV_OTLP_QUEUE_NAME &&
    (environment === "development" || environment === "test");
  if (batch.queue !== OTLP_QUEUE_NAME && !developmentQueue) throw new Error("Unsupported queue");
  const config = readOtlpDeliveryConfig(env);
  const report = (outcome: Diagnostic, details?: DiagnosticDetails) => {
    try {
      if (details) sink(outcome, details);
      else sink(outcome);
    } catch {
      /* diagnostics cannot change delivery */
    }
  };
  const retry = (message: QueueMessage, delaySeconds?: number) => {
    // Native max_retries and dead_letter_queue govern exhaustion.
    const attempt = Math.max(1, Math.min(10, message.attempts));
    const backoff = Math.min(MAX_RETRY_DELAY_SECONDS, 15 * 2 ** (attempt - 1));
    message.retry({ delaySeconds: Math.max(backoff, delaySeconds ?? 0) });
  };
  // Sequential sends bound outbound connections and memory per invocation.
  for (const message of batch.messages) {
    const parsed = envelopeSchema.safeParse(message.body);
    if (!parsed.success) {
      report("invalid");
      message.ack();
      continue;
    }
    const envelope = parsed.data;
    const now = Date.now();
    if (envelope.acceptedAt > now + 300000 || now - envelope.acceptedAt > MAX_QUEUE_AGE_MS) {
      report("expired");
      message.ack();
      continue;
    }
    const payload = decode(envelope);
    if (
      !payload ||
      !validateOtlpPayload(envelope.signal, payload, now, undefined, environment, true)
    ) {
      report("invalid");
      message.ack();
      continue;
    }
    if (!config || !config.signals[envelope.signal]) {
      report(config ? "disabled" : "unavailable");
      retry(message);
      continue;
    }
    const result = await deliverOtlp(config, envelope.signal, payload, send);
    if (result.outcome === "retry") {
      report("retry", { signal: envelope.signal, status: result.status });
      retry(message, result.delaySeconds);
    } else {
      if (result.outcome !== "sent")
        report(result.outcome, { signal: envelope.signal, status: result.status });
      message.ack();
    }
  }
}
