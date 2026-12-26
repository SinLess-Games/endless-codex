import type { MiddlewareHandler } from "hono";
import {
  DEVELOPMENT_ORIGIN,
  PRODUCTION_ORIGIN,
  SUPPORTED_TAURI_ORIGINS,
} from "@/shared/constants/application";
import { isApiPath } from "@/worker/middleware/request-context";
import type { WorkerAppEnv } from "@/worker/types";

const desktopOrigins = new Set<string>(SUPPORTED_TAURI_ORIGINS);
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

function allowedOrigin(origin: string, requestUrl: string, environment: string): boolean {
  if (desktopOrigins.has(origin)) return true;
  if (origin === (environment === "development" ? DEVELOPMENT_ORIGIN : PRODUCTION_ORIGIN)) {
    return true;
  }
  if (environment !== "development" && environment !== "test") return false;
  try {
    const supplied = new URL(origin);
    const target = new URL(requestUrl);
    return (
      origin === supplied.origin &&
      supplied.origin === target.origin &&
      localHosts.has(supplied.hostname) &&
      (supplied.protocol === "http:" || supplied.protocol === "https:")
    );
  } catch {
    return false;
  }
}

export const apiCors: MiddlewareHandler<WorkerAppEnv> = async (c, next) => {
  if (!isApiPath(c.req.path)) return next();
  const vary = (names: string[]) => {
    const existing = (c.res.headers.get("Vary") ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    if (!existing.includes("*")) {
      for (const name of names)
        if (!existing.some((value) => value.toLowerCase() === name.toLowerCase()))
          existing.push(name);
      c.header("Vary", existing.join(", "));
    }
  };
  const origin = c.req.header("origin");
  const permitted =
    origin !== undefined &&
    allowedOrigin(origin, c.req.url, c.get("config")?.environment ?? "production");
  if (c.req.method === "OPTIONS" && c.req.header("access-control-request-method")) {
    vary(["Origin", "Access-Control-Request-Method", "Access-Control-Request-Headers"]);
    if (!permitted || origin === undefined) return c.json({ error: "Forbidden" }, 403);
    const method = c.req.header("access-control-request-method")?.toUpperCase();
    if (!["GET", "HEAD", "POST"].includes(method ?? "")) return c.json({ error: "Forbidden" }, 403);
    const requestedHeaders = c.req.header("access-control-request-headers");
    if (
      requestedHeaders &&
      requestedHeaders
        .split(",")
        .some(
          (header) =>
            !["content-type", "authorization", "x-csrf-token"].includes(
              header.trim().toLowerCase(),
            ),
        )
    )
      return c.json({ error: "Forbidden" }, 403);
    c.header("Access-Control-Allow-Origin", origin);
    c.header("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS");
    c.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-CSRF-Token");
    c.header("Access-Control-Max-Age", "600");
    return c.body(null, 204);
  }
  await next();
  vary(["Origin"]);
  if (permitted) {
    c.header("Access-Control-Allow-Origin", origin);
  }
};
