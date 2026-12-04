import { acceptCampaignLive } from "@/worker/routes/campaign-live";
export { CampaignLiveRoom } from "@/worker/lib/campaign-live-room";
import { createAccountExportStore } from "@/worker/database/account-export";
import { createApp } from "@/worker/app";
import { consumeOtlpBatch } from "@/worker/lib/observability/otlp-queue";

const app = createApp();

export default {
  async fetch(request, env, ctx) {
    return (await acceptCampaignLive(request, env)) ?? app.fetch(request, env, ctx);
  },
  scheduled: async (controller, env) => {
    const vars = env as unknown as Record<string, unknown>;
    if (
      controller.cron === "*/10 * * * *" &&
      (vars.APP_ENV === "development" || vars.APP_ENV === "test") &&
      vars.AUTH_ACCOUNT_EXPORT_PREVIEW_ENABLED === "true" &&
      env.DB &&
      env.PROFILE_MEDIA
    ) {
      await createAccountExportStore(env.DB, env.PROFILE_MEDIA).process();
    }
  },
  queue: (batch: MessageBatch<unknown>, env: Env) => consumeOtlpBatch(batch, env),
} satisfies ExportedHandler<Env>;
