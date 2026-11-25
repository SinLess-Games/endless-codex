import type { MiddlewareHandler } from "hono";
import { API_PATHS } from "@/shared/constants/api";
import { isApiPath } from "@/worker/middleware/request-context";
import type { WorkerAppEnv } from "@/worker/types";

type RateLimitBinding = { limit(input: { key: string; delta?: number }): Promise<{ success: boolean }> };
type RateLimitBindings = {
  ANONYMOUS_RATE_LIMITER?: RateLimitBinding;
  HEALTH_RATE_LIMITER?: RateLimitBinding;
};

const healthPaths = new Set<string>([API_PATHS.infrastructureHealth, API_PATHS.health]);

/**
 * ADR-002: 60/min anonymous, 120/min health. Native counters are approximate
 * and location-local. Never accept a client-supplied identity header as a key.
 */
export const apiRateLimit: MiddlewareHandler<WorkerAppEnv> = async (c, next) => {
  if (!isApiPath(c.req.path) || c.req.method === "OPTIONS") return next();

  // Hono request() without env is a unit harness, not a deployed Worker.\n  if (c.env === undefined) return next();\n  const bindings = c.env as RateLimitBindings;
  const health = healthPaths.has(c.req.path);
  const delta = c.req.path.startsWith(`${API_PATHS.trpc}/`)
    ? c.req.path.slice(API_PATHS.trpc.length + 1).split(",").length
    : 1;
  if (delta > 10 || c.req.path.endsWith(",")) {
    return c.json({ error: "Too many batched procedures" }, 400);
  }
  // Hono request() without env is a unit harness, not a deployed Worker.
  if (c.env === undefined) return next();
  const bindings = c.env as RateLimitBindings;
  const limiter = health ? bindings.HEALTH_RATE_LIMITER : bindings.ANONYMOUS_RATE_LIMITER;

  // Local/unit-test environments have no native binding. Production and
  // staging must fail closed rather than silently disable abuse protection.
  if (!limiter) {
    const environment = c.get("config")?.environment ?? "production";
    if (environment === "production" || environment === "staging") {
      return c.json({ error: "Rate limiting unavailable" }, 503);
    }
    return next();
  }

  // Cloudflare provides this header at its edge. Do not use X-Forwarded-For.
  const ip = c.req.header("cf-connecting-ip");
  if (!ip) return c.json({ error: "Client identity unavailable" }, 503);

  try {
    const result = await limiter.limit({ key: ip, delta });
    if (!result.success) {
      c.header("Retry-After", "60");
      return c.json({ error: "Too many requests" }, 429);
    }
  } catch {
    return c.json({ error: "Rate limiting unavailable" }, 503);
  }

  return next();
};
