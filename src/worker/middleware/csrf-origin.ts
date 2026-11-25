import type { MiddlewareHandler } from "hono";
import { isApiPath } from "@/worker/middleware/request-context";
import type { WorkerAppEnv } from "@/worker/types";

const productionOrigin = "https://endless-codex.com";
const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Initial browser cross-site request guard. This is not a substitute for
 * session-bound CSRF tokens once cookie authentication is introduced.
 */
export const csrfOriginGuard: MiddlewareHandler<WorkerAppEnv> = async (c, next) => {
  if (!isApiPath(c.req.path) || safeMethods.has(c.req.method)) return next();

  const site = c.req.header("sec-fetch-site");
  if (site === "cross-site") return c.json({ error: "Forbidden" }, 403);

  const origin = c.req.header("origin");
  if (origin !== undefined) {
    const allowed = new Set([productionOrigin]);
    const env = c.get("config")?.environment;
    if (env === "development" || env === "test") {
      try {
        const requestUrl = new URL(c.req.url);
        if (localHosts.has(requestUrl.hostname) && /^https?:$/.test(requestUrl.protocol)) {
          allowed.add(requestUrl.origin);
        }
      } catch {
        // Invalid request URLs never extend the allowlist.
      }
    }
    if (!allowed.has(origin)) return c.json({ error: "Forbidden" }, 403);
  }

  // Origin-less requests can be legitimate non-browser clients. Cookie-based
  // authentication MUST require stronger CSRF checks in Phase 2.7.
  return next();
};
