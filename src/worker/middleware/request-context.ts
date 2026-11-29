import { createRequestMemo } from "@/worker/lib/cache/request-memo";
import type { Context, MiddlewareHandler } from "hono";
import { API_ROOT } from "@/shared/constants/api";
import { readWorkerConfig, type WorkerConfig } from "@/worker/config/environment";
import { selectHttpTimeout } from "@/worker/config/timeouts";
import {
  createRequestLogger,
  resolveDimensions,
  type LogSink,
  type RequestLogger,
} from "@/worker/lib/observability/logger";
import { scheduleRequestMeasurementExport } from "@/worker/lib/observability/request-measurements";
import { createRequestTrace } from "@/worker/lib/observability/tracing";
import { resolveApiVersion, type RequestContext } from "@/worker/lib/request/context";
import { createDeadline, type RequestDeadline } from "@/worker/lib/request/deadline";
import { renderHttpError } from "@/worker/middleware/error-handler";
import type { WorkerAppEnv } from "@/worker/types";

export function isApiPath(path: string): boolean {
  return path === API_ROOT || path.startsWith(`${API_ROOT}/`);
}

function getExecutionContext(c: Context<WorkerAppEnv>): ExecutionContext | undefined {
  try {
    return c.executionCtx as ExecutionContext;
  } catch {
    return undefined;
  }
}

export function requestContextMiddleware(
  selectTimeout = selectHttpTimeout,
  sink?: LogSink,
): MiddlewareHandler<WorkerAppEnv> {
  return async (c, next) => {
    if (!isApiPath(c.req.path)) return next();

    const startedAt = Date.now();
    const requestId = crypto.randomUUID();
    c.set("requestId", requestId);
    c.header("X-Request-Id", requestId);
    c.header("Cache-Control", "no-store");

    const dimensions = resolveDimensions(c.req.path, c.req.method);
    const executionCtx = getExecutionContext(c);
    const trace = createRequestTrace(executionCtx, dimensions);
    const makeLogger = (config: WorkerConfig) =>
      createRequestLogger({
        requestId,
        environment: config.environment,
        level: config.logLevel,
        dimensions,
        trace: trace.identity,
        sink,
      });
    // Fallback for early failures, including invalid environment or deadline configuration.
    let logger: RequestLogger = makeLogger({ environment: "production", logLevel: "info" });
    let deadline: RequestDeadline | undefined;

    try {
      deadline = createDeadline(
        selectTimeout(c.req.path, c.req.method),
        c.req.raw.signal,
        startedAt,
      );
      c.set("deadline", deadline);
      deadline.throwIfAborted();
      const env = c.env === undefined ? {} : c.env;
      const config = readWorkerConfig(env);
      logger = makeLogger(config);
      const requestContext: RequestContext = Object.freeze({
        requestId,
        get request() {
          return c.req.raw;
        },
        env,
        executionCtx,
        config,
        startedAt,
        apiVersion: resolveApiVersion(c.req.path),
        deadline,
        signal: deadline.signal,
        logger,
        memo: createRequestMemo(),
        trace: trace.identity,
      });
      c.set("config", config);
      c.set("requestContext", requestContext);
      logger.started();

      await next();
      deadline.throwIfAborted();
      // Raw Response handlers can bypass Hono prepared headers.
      c.header("X-Request-Id", requestId);
      c.header("Cache-Control", "no-store");
    } catch (error) {
      // Non-Error rejections, initialization failures and late cancellations.
      renderHttpError(c, error);
    } finally {
      deadline?.dispose();
      const measurement = {
        status: c.res.status,
        durationMs: Date.now() - startedAt,
        errorCode: c.get("errorCode"),
      };
      // Exactly one measurement of the final response, not one per error boundary.
      logger.completed(measurement);
      trace.finish(measurement);
      const config = c.get("config");
      if (config)
        scheduleRequestMeasurementExport(
          c.env,
          executionCtx,
          c.req.path,
          config.environment,
          dimensions,
          measurement,
          trace.identity,
        );
    }
  };
}
