import { createApp } from "@/worker/app";
import { consumeOtlpBatch } from "@/worker/lib/observability/otlp-queue";

const app = createApp();

export default {
  fetch: app.fetch,
  queue: (batch: MessageBatch<unknown>, env: Env) => consumeOtlpBatch(batch, env),
} satisfies ExportedHandler<Env>;
