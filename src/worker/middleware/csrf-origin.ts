import type { MiddlewareHandler } from "hono";
import {
  DEVELOPMENT_ORIGIN,
  PRODUCTION_ORIGIN,
  SUPPORTED_TAURI_ORIGINS,
} from "@/shared/constants/application";
import { isApiPath } from "@/worker/middleware/request-context";
import type { WorkerAppEnv } from "@/worker/types";

const desktopOrigins = new Set<string>(SUPPORTED_TAURI_ORIGINS);
const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Interim browser CSRF guard until Phase 6 session-bound tokens (#4).
 *
 * A missing Origin used to fall through and allow the request. Unsafe API
 * methods now need a positive same-origin or allowlisted-origin signal.
 * GET, HEAD, and OPTIONS stay exempt: they do not change state, and
 * same-origin browser GETs often omit Origin.
 *
 * Accepted signals:
 * 1. An allowlisted Origin. When the header is present it is authoritative,
 *    including the literal "null" opaque origin, which is never trusted.
 *    Sec-Fetch-Site: cross-site still passes only for packaged Tauri origins.
 *    The website and this API are both https://endless-codex.com, so a
 *    browser page there is same-origin, not cross-site.
 * 2. Otherwise Sec-Fetch-Site: same-origin. Browsers set this forbidden
 *    header; a cross-site page cannot forge it. same-site is not enough,
 *    because a sibling subdomain is a different origin.
 * 3. Otherwise a Referer whose origin is on that same allowlist. Cross-site
 *    fetch metadata still limits this to a Tauri Referer. A Referer that is
 *    present but not allowlisted fails closed, even if fetch metadata says
 *    same-origin, because the two headers would disagree.
 *
 * Clients, and why there is no missing-Origin exemption:
 * - Browser tRPC (`httpBatchLink`) uses fetch and does not set Origin itself.
 *   Queries are GET and never reach this check. Mutations are POST; the
 *   browser sends Origin and Sec-Fetch-Site: same-origin. Dev is same-origin
 *   through Vite, so the dev/test allowlist is only the request's own
 *   loopback origin in addition to the explicit hosted development origin.
 * - Packaged Tauri (desktop and mobile) uses that same fetch client against
 *   the hosted API. WebView2, WKWebView, and WebKitGTK send Origin
 *   `http://tauri.localhost` or `tauri://localhost`, both already allowlisted.
 *   The call is cross-site, so Sec-Fetch-Site: same-origin does not describe
 *   it. Referer is often dropped on the http→https hop, so Origin is the
 *   desktop signal; an allowlisted Referer is only a fallback. There is no
 *   native Rust HTTP client.
 * - This Worker never calls its own API. Prometheus remote write is outbound
 *   and does not pass through this middleware. A blanket non-browser bypass
 *   would reopen the hole, so curl and the Hono test harness must send one
 *   of the signals above. Non-browsers can forge Origin and Sec-Fetch-Site;
 *   that is outside browser CSRF. Phase 6 tokens, plus SameSite cookies,
 *   are what will bind cookie sessions. Bearer clients can be exempted then
 *   because they do not rely on ambient cookies.
 */
function allowedOrigins(requestUrl: string, environment: string | undefined): Set<string> {
  const allowed = new Set<string>([
    environment === "development" ? DEVELOPMENT_ORIGIN : PRODUCTION_ORIGIN,
    ...SUPPORTED_TAURI_ORIGINS,
  ]);
  if (environment !== "development" && environment !== "test") return allowed;
  try {
    const request = new URL(requestUrl);
    if (
      localHosts.has(request.hostname) &&
      (request.protocol === "http:" || request.protocol === "https:")
    ) {
      allowed.add(request.origin);
    }
  } catch {
    // Invalid request URLs never extend the allowlist.
  }
  return allowed;
}

/**
 * Browsers send an absolute Referer. `tauri:` is not a special scheme, so
 * `URL.origin` serializes it as "null"; compare the scheme and host instead.
 * Userinfo is rejected so a parsed origin cannot hide a different host.
 */
function originFromReferer(referer: string): string | undefined {
  let url: URL;
  try {
    url = new URL(referer);
  } catch {
    return undefined;
  }
  if (url.username !== "" || url.password !== "") return undefined;
  if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
  if (url.protocol === "tauri:" && url.hostname === "localhost" && url.port === "") {
    return "tauri://localhost";
  }
  return undefined;
}

function passesCrossSitePolicy(site: string | undefined, candidate: string): boolean {
  return site !== "cross-site" || desktopOrigins.has(candidate);
}

export const csrfOriginGuard: MiddlewareHandler<WorkerAppEnv> = async (c, next) => {
  if (!isApiPath(c.req.path) || safeMethods.has(c.req.method)) return next();

  const site = c.req.header("sec-fetch-site")?.trim().toLowerCase();
  const origin = c.req.header("origin");
  const allowed = allowedOrigins(c.req.url, c.get("config")?.environment);

  if (origin !== undefined) {
    if (!allowed.has(origin) || !passesCrossSitePolicy(site, origin)) {
      return c.json({ error: "Forbidden" }, 403);
    }
    return next();
  }

  const refererHeader = c.req.header("referer");
  const referer = refererHeader === undefined ? undefined : originFromReferer(refererHeader);
  if (refererHeader !== undefined && (referer === undefined || !allowed.has(referer))) {
    return c.json({ error: "Forbidden" }, 403);
  }

  // Same-origin fetch metadata is itself the proof when Origin was omitted.
  if (site === "same-origin") return next();

  if (referer !== undefined && allowed.has(referer) && passesCrossSitePolicy(site, referer)) {
    return next();
  }

  return c.json({ error: "Forbidden" }, 403);
};
