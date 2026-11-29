import { Hono } from "hono";
import { trpcServer } from "@hono/trpc-server";
import { appRouter } from "@/worker/trpc/root";
import { SERVICE_NAME } from "@/shared/constants/application";
import { API_PATHS } from "@/shared/constants/api";
import { MethodNotSupportedError, ResourceNotFoundError } from "@/worker/lib/errors/app-error";
import { consoleSink, type LogSink } from "@/worker/lib/observability/logger";
import { renderHttpError } from "@/worker/middleware/error-handler";
import { csrfOriginGuard } from "@/worker/middleware/csrf-origin";
import { apiCors } from "@/worker/middleware/cors";
import { apiBodyLimit } from "@/worker/middleware/body-limit";
import { apiRateLimit } from "@/worker/middleware/rate-limit";
import { isApiPath, requestContextMiddleware } from "@/worker/middleware/request-context";
import { apiSecurityHeaders } from "@/worker/middleware/security-headers";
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

  app.use("*", csrfOriginGuard);
  app.use("*", apiRateLimit);
  app.use("*", apiBodyLimit);

  // Reject unsupported HTTP methods before the tRPC content-type parser.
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
