import type { Context, MiddlewareHandler } from "hono";
import { API_ROOT } from "@/shared/constants/api";
import { readWorkerConfig } from "@/worker/config/environment";
import { selectHttpTimeout } from "@/worker/config/timeouts";
import { resolveApiVersion, type RequestContext } from "@/worker/lib/request/context";
import { createDeadline } from "@/worker/lib/request/deadline";
import { renderHttpError } from "@/worker/middleware/error-handler";
import type { WorkerAppEnv } from "@/worker/types";

export function isApiPath(path: string): boolean {
  return path === API_ROOT || path.startsWith(`${API_ROOT}/`);
}

function getExecutionContext(c: Context<WorkerAppEnv>): ExecutionContext | undefined {
  // Hono's getter throws in request harnesses that omit a Worker execution context.
  try {
    return c.executionCtx as ExecutionContext;
  } catch {
    return undefined;
  }
}

export function requestContextMiddleware(
  selectTimeout = selectHttpTimeout,
): MiddlewareHandler<WorkerAppEnv> {
  return async (c, next) => {
    if (!isApiPath(c.req.path)) return next();

    const startedAt = Date.now();
    const requestId = crypto.randomUUID();
    c.set("requestId", requestId);
    c.header("X-Request-Id", requestId);
    c.header("Cache-Control", "no-store");

    const deadline = createDeadline(
      selectTimeout(c.req.path, c.req.method),
      c.req.raw.signal,
      startedAt,
    );
    c.set("deadline", deadline);

    try {
      deadline.throwIfAborted();
      const env = c.env === undefined ? {} : c.env;
      const config = readWorkerConfig(env);
      const requestContext: RequestContext = Object.freeze({
        requestId,
        request: c.req.raw,
        env,
        executionCtx: getExecutionContext(c),
        config,
        startedAt,
        apiVersion: resolveApiVersion(c.req.path),
        deadline,
        signal: deadline.signal,
      });
      c.set("config", config);
      c.set("requestContext", requestContext);

      await next();
      // Hono may already have handled a downstream Error. Do not return a late success.
      deadline.throwIfAborted();
      // Raw Response handlers can bypass Hono prepared headers.
      c.header("X-Request-Id", requestId);
      c.header("Cache-Control", "no-store");
    } catch (error) {
      // Hono's onError handles Error instances, not arbitrary rejected values.
      c.res = renderHttpError(c, error);
    } finally {
      deadline.dispose();
    }
  };
}
