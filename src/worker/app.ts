import {
  STRIPE_CHECKOUT_PREVIEW_PATH,
  handleStripeCheckoutPreview,
} from "@/worker/routes/stripe-checkout-preview";
import {
  deletionBase,
  deletionActions,
  handleAccountDeletionPreview,
} from "@/worker/routes/account-deletion-preview";
import {
  accountExportPreviewBase,
  accountExportActions,
  handleAccountExportPreview,
} from "@/worker/routes/account-export-preview";
import {
  handleProfileBlocking,
  handlePublicProfile,
  profileBlockingActions,
  profileBlockingPreviewBase,
  publicProfilesPreviewBase,
} from "@/worker/routes/public-profile-preview";
import {
  handleProfileCosmeticsPreview,
  profileCosmeticActions,
  profileCosmeticsBase,
} from "@/worker/routes/profile-cosmetics-preview";
import {
  handleHostedDevAndroid,
  hostedDevAndroidAssetLinks,
  hostedDevWebPreferences,
} from "@/worker/routes/auth-android-hosted-dev";
import {
  NATIVE_AUTH_PREVIEW,
  nativeAuthPreviewActions,
  handleNativeAuthPreview,
} from "@/worker/routes/auth-native-preview";
import {
  ACCOUNT_PROFILE_PREVIEW_BASE,
  accountProfilePreviewActions,
  handleAccountProfilePreview,
} from "@/worker/routes/account-profile-preview";
import { STRIPE_WEBHOOK_PATH, handleStripeWebhook } from "@/worker/routes/stripe-webhook";
import { Hono } from "hono";
import { trpcServer } from "@hono/trpc-server";
import { appRouter } from "@/worker/trpc/root";
import { SERVICE_NAME } from "@/shared/constants/application";
import { API_PATHS } from "@/shared/constants/api";
import { MethodNotSupportedError, ResourceNotFoundError } from "@/worker/lib/errors/app-error";
import {
  emitSandboxBillingReviewQueued,
  scheduleSandboxBillingReviewWarning,
} from "@/worker/lib/observability/billing-review";
import { consoleSink, type LogSink } from "@/worker/lib/observability/logger";
import { renderHttpError } from "@/worker/middleware/error-handler";
import { csrfOriginGuard } from "@/worker/middleware/csrf-origin";
import { apiCors } from "@/worker/middleware/cors";
import { apiBodyLimit } from "@/worker/middleware/body-limit";
import { apiRateLimit } from "@/worker/middleware/rate-limit";
import { isApiPath, requestContextMiddleware } from "@/worker/middleware/request-context";
import { apiSecurityHeaders } from "@/worker/middleware/security-headers";
import {
  AUTH_PASSWORD_RESET_PREVIEW_PATH,
  AUTH_REGISTRATION_PREVIEW_PATH,
  AUTH_VERIFICATION_RESEND_PREVIEW_PATH,
  handleCredentialPreview,
} from "@/worker/routes/auth-credentials-preview";
import {
  AUTH_PASSWORD_RECOVERY_PREVIEW_PATH,
  requestPasswordRecoveryPreview,
} from "@/worker/routes/auth-password-recovery-preview";
import {
  AUTH_EMAIL_CODE_START_PATH,
  AUTH_EMAIL_CODE_VERIFY_PATH,
  handleEmailCodePreview,
} from "@/worker/routes/auth-email-code-preview";
import {
  AUTH_MFA_PASSWORD_PATH,
  AUTH_MFA_VERIFY_PATH,
  handleMfaPreview,
} from "@/worker/routes/auth-mfa-preview";
import { AUTH_VERIFY_EMAIL_PATH, verifyEmailPreview } from "@/worker/routes/auth-verify-email";
import {
  AUTH_CONNECTIONS_CSRF,
  AUTH_CONNECTIONS_BEGIN,
  AUTH_CONNECTIONS_UNLINK,
  AUTH_CONNECTIONS_LIST,
  handleAuthConnectionsPreview,
} from "@/worker/routes/auth-connections-preview";
import {
  AUTH_ENROLLMENT_CSRF_PATH,
  AUTH_ENROLLMENT_START_PATH,
  AUTH_ENROLLMENT_CONFIRM_PATH,
  handleAuthenticatorEnrollment,
} from "@/worker/routes/auth-enrollment-preview";
import {
  AUTH_PASSKEY_PREVIEW_BASE,
  handlePasskeyPreview,
  passkeyPreviewActions,
} from "@/worker/routes/auth-passkey-preview";
import {
  AUTH_SESSION_MANAGEMENT_PREVIEW_BASE,
  sessionManagementPreviewActions,
  handleSessionManagementPreview,
} from "@/worker/routes/auth-session-management-preview";
import {
  AUTHORIZATION_CAMPAIGN_PREVIEW,
  AUTHORIZATION_ACCOUNT_PREVIEW,
  authorizationAccountActions,
  campaignAuthorizationPreviewActions,
  handleAuthorizationCampaignPreview,
} from "@/worker/routes/authorization-preview";
import { AUTH_PREVIEW_PATH, handleAuthPreview } from "@/worker/routes/auth-preview";
import { createHealthResponse } from "@/worker/routes/health";
import { createDetailedHealthResponse } from "@/worker/routes/detailed-health";
import { getPublicVersion, PUBLIC_CACHE_NAME } from "@/worker/lib/cache/public-version";
import { receiveOtlp, type OtlpAdmission } from "@/worker/routes/otlp";
import { createQueueOtlpAdmission } from "@/worker/lib/observability/otlp-queue";
import type { WorkerAppEnv } from "@/worker/types";

export function createApp(
  selectTimeout?: (path: string, method: string) => number,
  sink?: LogSink,
  otlpAdmission?: OtlpAdmission,
) {
  const app = new Hono<WorkerAppEnv>();

  app.use("*", apiSecurityHeaders);
  app.use("*", requestContextMiddleware(selectTimeout, sink));
  app.use("*", apiCors);
  // Machine-only receiver routes use dedicated bearer authorization instead of
  // ambient browser cookies. The ordinary API origin guard remains unchanged.
  // Without an admission implementation these routes fail closed.
  const otlpRoutes = [
    [API_PATHS.otlpMetrics, "metrics"],
    [API_PATHS.otlpLogs, "logs"],
    [API_PATHS.otlpTraces, "traces"],
  ] as const;
  for (const [path, signal] of otlpRoutes) {
    app.post(path, apiRateLimit, (c) =>
      receiveOtlp(
        c.req.raw,
        signal,
        c.env,
        c.get("deadline"),
        otlpAdmission ?? createQueueOtlpAdmission(c.env, signal),
      ),
    );
  }

  // Stripe is a machine-to-machine sender: signature verification replaces browser CSRF.
  // Keep this route before the browser origin guard; the handler fails closed.
  app.all(STRIPE_WEBHOOK_PATH, (c) => {
    const { environment } = c.get("config");
    return handleStripeWebhook(c.req.raw, c.env, environment, () => {
      emitSandboxBillingReviewQueued(environment, sink);
      scheduleSandboxBillingReviewWarning(c.env, c.get("requestContext").executionCtx, environment);
    });
  });

  app.use("*", csrfOriginGuard);
  app.use("*", apiRateLimit);
  app.use("*", apiBodyLimit);

  app.all(STRIPE_CHECKOUT_PREVIEW_PATH, (c) =>
    handleStripeCheckoutPreview(c.req.raw, c.env, c.get("config").environment),
  );

  app.all(AUTH_REGISTRATION_PREVIEW_PATH, (c) =>
    handleCredentialPreview("register", c.req.raw, c.env, c.get("config").environment),
  );
  app.all(AUTH_VERIFICATION_RESEND_PREVIEW_PATH, (c) =>
    handleCredentialPreview(
      "resend",
      c.req.raw,
      c.env,
      c.get("config").environment,
      c.get("requestContext").executionCtx,
    ),
  );
  app.all(AUTH_PASSWORD_RESET_PREVIEW_PATH, (c) =>
    handleCredentialPreview("reset", c.req.raw, c.env, c.get("config").environment),
  );
  app.all(AUTH_PASSWORD_RECOVERY_PREVIEW_PATH, (c) =>
    requestPasswordRecoveryPreview(
      c.req.raw,
      c.env,
      c.get("config").environment,
      c.get("requestContext").executionCtx,
    ),
  );
  app.all(AUTH_EMAIL_CODE_START_PATH, (c) =>
    handleEmailCodePreview(
      "request",
      c.req.raw,
      c.env,
      c.get("config").environment,
      c.get("requestContext").executionCtx,
    ),
  );
  app.all(AUTH_EMAIL_CODE_VERIFY_PATH, (c) =>
    handleEmailCodePreview(
      "verify",
      c.req.raw,
      c.env,
      c.get("config").environment,
      c.get("requestContext").executionCtx,
    ),
  );
  app.all(AUTH_ENROLLMENT_CSRF_PATH, (c) =>
    handleAuthenticatorEnrollment("csrf", c.req.raw, c.env, c.get("config").environment),
  );
  app.all(AUTH_ENROLLMENT_START_PATH, (c) =>
    handleAuthenticatorEnrollment("start", c.req.raw, c.env, c.get("config").environment),
  );
  app.all(AUTH_ENROLLMENT_CONFIRM_PATH, (c) =>
    handleAuthenticatorEnrollment("confirm", c.req.raw, c.env, c.get("config").environment),
  );
  app.all(AUTH_MFA_PASSWORD_PATH, (c) =>
    handleMfaPreview("password", c.req.raw, c.env, c.get("config").environment),
  );
  app.all(AUTH_MFA_VERIFY_PATH, (c) =>
    handleMfaPreview("verify", c.req.raw, c.env, c.get("config").environment),
  );
  app.all(AUTH_VERIFY_EMAIL_PATH, (c) =>
    verifyEmailPreview(c.req.raw, c.env, c.get("config").environment),
  );
  app.all(AUTH_CONNECTIONS_CSRF, (c) =>
    handleAuthConnectionsPreview("csrf", c.req.raw, c.env, c.get("config").environment),
  );
  app.all(AUTH_CONNECTIONS_BEGIN, (c) =>
    handleAuthConnectionsPreview("begin", c.req.raw, c.env, c.get("config").environment),
  );
  app.all(AUTH_CONNECTIONS_LIST, (c) =>
    handleAuthConnectionsPreview("list", c.req.raw, c.env, c.get("config").environment),
  );
  app.all(AUTH_CONNECTIONS_UNLINK, (c) =>
    handleAuthConnectionsPreview("unlink", c.req.raw, c.env, c.get("config").environment),
  );
  for (const action of passkeyPreviewActions) {
    app.all(AUTH_PASSKEY_PREVIEW_BASE + "/" + action, (c) =>
      handlePasskeyPreview(action, c.req.raw, c.env, c.get("config").environment),
    );
  }
  app.get("/.well-known/assetlinks.json", (c) => hostedDevAndroidAssetLinks(c.req.raw, c.env));
  for (const action of nativeAuthPreviewActions) {
    app.all(NATIVE_AUTH_PREVIEW + "/" + action, (c) => {
      const environment = c.get("config").environment;
      return action !== "campaign-sync" &&
        new URL(c.req.url).origin === "https://dev.endless-codex.com"
        ? handleHostedDevAndroid(action, c.req.raw, c.env, environment)
        : handleNativeAuthPreview(action, c.req.raw, c.env, environment);
    });
  }
  app.all("/api/v1/account/dev-preferences", (c) =>
    hostedDevWebPreferences(c.req.raw, c.env, c.get("config").environment),
  );
  app.get(publicProfilesPreviewBase + "/:username/media/:slot", (c) =>
    handlePublicProfile(
      c.req.raw,
      c.env,
      c.get("config").environment,
      c.req.param("username") ?? "",
      c.req.param("slot") ?? "",
    ),
  );
  app.get(publicProfilesPreviewBase + "/:username", (c) =>
    handlePublicProfile(
      c.req.raw,
      c.env,
      c.get("config").environment,
      c.req.param("username") ?? "",
    ),
  );
  for (const action of profileBlockingActions) {
    app.all(profileBlockingPreviewBase + "/" + action, (c) =>
      handleProfileBlocking(action, c.req.raw, c.env, c.get("config").environment),
    );
  }
  app.get(profileCosmeticsBase + "/assets/:id", (c) =>
    handleProfileCosmeticsPreview(
      "asset",
      c.req.raw,
      c.env,
      c.get("config").environment,
      c.req.param("id"),
    ),
  );
  for (const action of profileCosmeticActions) {
    app.all(profileCosmeticsBase + "/" + action, (c) =>
      handleProfileCosmeticsPreview(action, c.req.raw, c.env, c.get("config").environment),
    );
  }
  for (const action of deletionActions) {
    app.all(deletionBase + "/" + action, (c) =>
      handleAccountDeletionPreview(action, c.req.raw, c.env, c.get("config").environment),
    );
  }
  for (const action of accountExportActions) {
    app.all(accountExportPreviewBase + "/" + action, (c) =>
      handleAccountExportPreview(action, c.req.raw, c.env, c.get("config").environment, (task) => {
        c.executionCtx.waitUntil(task().catch(() => undefined));
      }),
    );
  }
  for (const action of accountProfilePreviewActions) {
    app.all(ACCOUNT_PROFILE_PREVIEW_BASE + "/" + action, (c) =>
      handleAccountProfilePreview(action, c.req.raw, c.env, c.get("config").environment),
    );
  }
  for (const action of sessionManagementPreviewActions) {
    app.all(AUTH_SESSION_MANAGEMENT_PREVIEW_BASE + "/" + action, (c) =>
      handleSessionManagementPreview(action, c.req.raw, c.env, c.get("config").environment),
    );
  }
  app.all(AUTHORIZATION_CAMPAIGN_PREVIEW, (c) =>
    handleAuthorizationCampaignPreview(
      c.req.raw,
      c.req.param("campaignId"),
      c.env,
      c.get("config").environment,
    ),
  );
  for (const action of campaignAuthorizationPreviewActions) {
    app.all(AUTHORIZATION_CAMPAIGN_PREVIEW + "/" + action, (c) =>
      handleAuthorizationCampaignPreview(
        c.req.raw,
        c.req.param("campaignId") ?? "",
        c.env,
        c.get("config").environment,
        action,
      ),
    );
  }
  for (const action of authorizationAccountActions) {
    app.all(AUTHORIZATION_ACCOUNT_PREVIEW + "/" + action, (c) =>
      handleAuthorizationCampaignPreview(c.req.raw, "", c.env, c.get("config").environment, action),
    );
  }
  app.all(AUTH_PREVIEW_PATH, (c) =>
    handleAuthPreview(c.req.raw, c.env, c.get("config").environment),
  );
  app.all(`${AUTH_PREVIEW_PATH}/*`, (c) =>
    handleAuthPreview(c.req.raw, c.env, c.get("config").environment),
  );

  // API security headers apply no-store to both single and batched calls.
  app.use(`${API_PATHS.trpc}/*`, async (c, next) => {
    if (c.req.method !== "GET" && c.req.method !== "POST") {
      c.header("Allow", "GET, POST");
      return c.json({ error: "Method not supported" }, 405);
    }
    await next();
  });

  app.use(
    `${API_PATHS.trpc}/*`,
    trpcServer({
      router: appRouter,
      endpoint: API_PATHS.trpc,
      createContext: (_opts, c) => c.get("requestContext"),
    }),
  );

  app.get(API_PATHS.legacy, (c) => c.json({ name: "Cloudflare" }));
  app.get(API_PATHS.infrastructureHealth, (c) => c.json(createHealthResponse()));
  app.get(API_PATHS.health, (c) => c.json(createHealthResponse()));
  app.get(API_PATHS.detailedHealth, async (c) => {
    // Provider-supplied identity; never derive it from the request override.
    const versionId = c.env?.RELEASE_VERSION?.id;
    if (versionId && /^[0-9a-f-]{36}$/.test(versionId))
      c.header("X-Endless-Codex-Worker-Version", versionId);
    const result = await createDetailedHealthResponse(c.env);
    return c.json(result, result.status === "unhealthy" ? 503 : 200);
  });
  app.get(API_PATHS.version, async (c) => {
    const context = c.get("requestContext");
    const enabled =
      (context.env as Record<string, unknown>).CACHE_PUBLIC_VERSION_ENABLED === "true";
    const data = await getPublicVersion({
      request: c.req.raw,
      environment: context.config.environment,
      enabled,
      deadline: context.deadline,
      open: () => caches.open(PUBLIC_CACHE_NAME),
      diagnostic: (outcome) => {
        // A fixed bounded event, no request identity, key or payload.
        if (enabled) {
          const emit = sink ?? consoleSink;
          try {
            void Promise.resolve(
              emit({
                event: "cache.public_version",
                service: SERVICE_NAME,
                "service.name": SERVICE_NAME,
                "deployment.environment.name": context.config.environment,
                level: outcome === "error" ? "warn" : "info",
                timestamp: new Date().toISOString(),
                outcome,
                environment: context.config.environment,
              }),
            ).catch(() => undefined);
          } catch {
            /* non-blocking diagnostics */
          }
        }
      },
    });
    return c.json(data);
  });

  // CORS middleware precedes these method handlers.
  for (const path of [
    API_PATHS.legacy,
    API_PATHS.infrastructureHealth,
    API_PATHS.health,
    API_PATHS.detailedHealth,
    API_PATHS.version,
  ]) {
    app.all(path, (c) => {
      c.set("allowReadMethods", true);
      return renderHttpError(c, new MethodNotSupportedError());
    });
  }

  app.notFound((c) =>
    isApiPath(c.req.path)
      ? renderHttpError(c, new ResourceNotFoundError())
      : c.text("Not Found", 404),
  );

  app.onError((error, c) =>
    isApiPath(c.req.path) ? renderHttpError(c, error) : c.text("Internal Server Error", 500),
  );

  return app;
}
