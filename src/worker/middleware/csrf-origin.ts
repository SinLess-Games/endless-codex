import type { MiddlewareHandler } from "hono";
import { PRODUCTION_ORIGIN, SUPPORTED_TAURI_ORIGINS } from "@/shared/constants/application";
import { isApiPath } from "@/worker/middleware/request-context";
import type { WorkerAppEnv } from "@/worker/types";

const desktopOrigins = new Set<string>(SUPPORTED_TAURI_ORIGINS);
const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Initial browser cross-site request guard. This is not a substitute for
 * session-bound CSRF tokens once cookie authentication is introduced.
 */
export const csrfOriginGuard: MiddlewareHandler<WorkerAppEnv> = async (c, next) => {
  if (!isApiPath(c.req.path) || safeMethods.has(c.req.method)) return next();

  const site = c.req.header("sec-fetch-site");
  const origin = c.req.header("origin");
  // Packaged Tauri webviews are cross-site relative to the hosted API.
  // Preserve the cross-site browser rejection for every other origin.
  if (site === "cross-site" && (origin === undefined || !desktopOrigins.has(origin))) {
    return c.json({ error: "Forbidden" }, 403);
  }
  if (origin !== undefined) {
    const allowed = new Set<string>([PRODUCTION_ORIGIN, ...SUPPORTED_TAURI_ORIGINS]);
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
