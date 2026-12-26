import type { MiddlewareHandler } from "hono";
import { isApiPath } from "@/worker/middleware/request-context";
import type { WorkerAppEnv } from "@/worker/types";

/**
 * API-only baseline headers. A browser CSP belongs to the HTML asset policy,
 * not to JSON API responses. Do not advertise HSTS for local HTTP development.
 */
export const apiSecurityHeaders: MiddlewareHandler<WorkerAppEnv> = async (c, next) => {
  if (!isApiPath(c.req.path)) return next();
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  // A route may choose a scoped server-defined policy for an HTML document.
  if (!c.res.headers.has("Referrer-Policy")) c.header("Referrer-Policy", "no-referrer");
  c.header("X-Frame-Options", "DENY");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
  c.header("Cache-Control", "no-store");
};
