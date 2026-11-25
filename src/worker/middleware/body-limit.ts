import { bodyLimit } from "hono/body-limit";
import type { MiddlewareHandler } from "hono";
import { isApiPath } from "@/worker/middleware/request-context";
import type { WorkerAppEnv } from "@/worker/types";

export const MAX_API_BODY_BYTES = 1024 * 1024;

/**
 * Enforce the application-level JSON request cap independently of the much
 * larger Cloudflare zone upload limit. Hono checks streamed bodies as well
 * as Content-Length, so omitting or falsifying the header does not bypass it.
 */
const boundedBody = bodyLimit({
  maxSize: MAX_API_BODY_BYTES,
  onError: (c) => c.json({ error: "Request body too large" }, 413),
});

export const apiBodyLimit: MiddlewareHandler<WorkerAppEnv> = async (c, next) => {
  if (!isApiPath(c.req.path) || !["POST", "PUT", "PATCH"].includes(c.req.method)) {
    return next();
  }
  return boundedBody(c, next);
};
