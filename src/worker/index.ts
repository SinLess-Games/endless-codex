import { campaignMemorySearchFromEnv } from "@/worker/lib/rules/campaign-memory-search";
import { cleanupAuthorizationRetention } from "@/worker/database/authorization-retention";
import { createAuthSecurityHistory } from "@/worker/database/auth-security-history";
import { createSecurityNoticeDelivery } from "@/worker/lib/auth/action-email";
import { acceptCampaignLive } from "@/worker/routes/campaign-live";
export { CampaignLiveRoom } from "@/worker/lib/campaign-live-room";
import { createAccountExportStore } from "@/worker/database/account-export";
import { createApp } from "@/worker/app";

const app = createApp();

export default {
  async fetch(request, env, ctx) {
    return (await acceptCampaignLive(request, env)) ?? app.fetch(request, env, ctx);
  },
  scheduled: async (controller, env) => {
    const vars = env as unknown as Record<string, unknown>;
    if (controller.cron === "*/10 * * * *" && vars.APP_ENV === "development" && env.DB) {
      const history = createAuthSecurityHistory(env.DB);
      const now = new Date();
      const start = Number(vars.AUTH_SECURITY_NOTICES_START_AT);
      await history.reconcile(
        now,
        Number.isSafeInteger(start) && start > 0 ? start : now.getTime(),
      );
      await history.cleanup(now);
      if (vars.AUTH_AUTHORIZATION_RETENTION_ENABLED === "true")
        await cleanupAuthorizationRetention(env.DB, now);
      if (
        typeof vars.AUTH_RESEND_API_KEY === "string" &&
        typeof vars.AUTH_EMAIL_SENDER === "string" &&
        vars.AUTH_EMAIL_PUBLIC_ORIGIN === "https://dev.endless-codex.com"
      ) {
        const send = createSecurityNoticeDelivery({
          apiKey: vars.AUTH_RESEND_API_KEY,
          senderAddress: vars.AUTH_EMAIL_SENDER,
          appOrigin: vars.AUTH_EMAIL_PUBLIC_ORIGIN,
        });
        for (let i = 0; i < 5; i++) if (!(await history.process(send, now))) break;
      }
    }
    if (
      controller.cron === "*/10 * * * *" &&
      vars.APP_ENV === "development" &&
      vars.AUTH_CAMPAIGN_MEMORY_INDEX_ENABLED === "true" &&
      env.RULESET_PLUGIN_INDEX &&
      env.RULESET_EMBEDDINGS
    ) {
      const service = campaignMemorySearchFromEnv(env);
      // At most five small confirmed memories per maintenance run.
      for (let i = 0; i < 5; i++) {
        try {
          if (!(await service.indexNext(new Date()))) break;
        } catch {
          break;
        }
      }
    }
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
} satisfies ExportedHandler<Env>;
