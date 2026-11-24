import { Hono, type Context } from "hono";
import { API_PATHS, API_ROOT } from "@/shared/constants/api";
import { httpErrorResponseSchema, type ApiError } from "@/shared/schemas/errors";
import { readWorkerConfig } from "@/worker/config/environment";
import { createHealthResponse } from "@/worker/routes/health";
import { createVersionResponse } from "@/worker/routes/version";
import type { WorkerAppEnv } from "@/worker/types";

type ApiContext = Context<WorkerAppEnv>;
type ErrorStatus = 404 | 405 | 500;
type PublicError = Pick<ApiError, "code" | "category" | "message" | "retryable">;

const publicErrors: Record<ErrorStatus, PublicError> = {
  404: {
    code: "NOT_FOUND",
    category: "RESOURCE",
    message: "The requested API route was not found.",
    retryable: false,
  },
  405: {
    code: "METHOD_NOT_SUPPORTED",
    category: "VALIDATION",
    message: "The requested HTTP method is not supported.",
    retryable: false,
  },
  500: {
    code: "INTERNAL_SERVER_ERROR",
    category: "INTERNAL",
    message: "An unexpected server error occurred.",
    retryable: false,
  },
};

function isApiPath(path: string): boolean {
  return path === API_ROOT || path.startsWith(`${API_ROOT}/`);
}

// Minimal transport error handling. Phase 2.3 will expand this.
function errorResponse(c: ApiContext, status: ErrorStatus) {
  const requestId = c.get("requestId") ?? crypto.randomUUID();
  c.header("X-Request-Id", requestId);
  c.header("Cache-Control", "no-store");

  const body = httpErrorResponseSchema.parse({
    error: {
      ...publicErrors[status],
      requestId,
      timestamp: new Date().toISOString(),
    },
  });

  return c.json(body, status);
}

export function createApp() {
  const app = new Hono<WorkerAppEnv>();

  app.use("*", async (c, next) => {
    if (!isApiPath(c.req.path)) {
      return next();
    }

    // Request-scoped only. Do not trust client-supplied correlation IDs.
    const requestId = crypto.randomUUID();
    c.set("requestId", requestId);
    c.header("X-Request-Id", requestId);
    c.header("Cache-Control", "no-store");
    c.set("config", readWorkerConfig(c.env === undefined ? {} : c.env));

    await next();
  });

  app.get(API_PATHS.legacy, (c) => c.json({ name: "Cloudflare" }));
  app.get(API_PATHS.infrastructureHealth, (c) => c.json(createHealthResponse()));
  app.get(API_PATHS.health, (c) => c.json(createHealthResponse()));
  app.get(API_PATHS.version, (c) => c.json(createVersionResponse()));

  // Register after GET handlers; future CORS middleware must precede these routes.
  for (const path of [
    API_PATHS.legacy,
    API_PATHS.infrastructureHealth,
    API_PATHS.health,
    API_PATHS.version,
  ]) {
    app.all(path, (c) => {
      c.header("Allow", "GET, HEAD");
      return errorResponse(c, 405);
    });
  }

  app.notFound((c) => (isApiPath(c.req.path) ? errorResponse(c, 404) : c.text("Not Found", 404)));

  app.onError((_error, c) => {
    // Never expose exception messages, stacks, binding values or raw inputs.
    // Structured diagnostic logging is introduced in Phase 2.4.
    return isApiPath(c.req.path)
      ? errorResponse(c, 500)
      : c.text("Internal Server Error", 500);
  });

  return app;
}
