import { APPLICATION_VERSION, PRODUCTION_ORIGIN } from "@/shared/constants/application";
import { API_PATHS } from "@/shared/constants/api";
import { versionResponseSchema, type VersionResponse } from "@/shared/schemas/system";
import type { AppEnvironment } from "@/worker/config/environment";
import type { RequestDeadline } from "@/worker/lib/request/deadline";
import { createVersionResponse } from "@/worker/routes/version";

export const PUBLIC_CACHE_NAME = "endless-codex-public-data-v1";
export const PUBLIC_VERSION_TTL_SECONDS = 300;
export const MAX_CACHE_BYTES = 1024;
const CACHE_BUDGET_MS = 100;
export type CacheOutcome = "hit" | "miss" | "bypass" | "error" | "invalidation";
export type CacheDiagnostic = (outcome: CacheOutcome) => void;
export type DataCache = Pick<Cache, "match" | "put" | "delete">;

export function publicVersionKey(environment: AppEnvironment): Request {
  return new Request(
    PRODUCTION_ORIGIN +
      "/api/v1/internal-cache/version/v1/" +
      environment +
      "/" +
      encodeURIComponent(APPLICATION_VERSION),
  );
}

export function isPublicVersionEligible(request: Request): boolean {
  const url = new URL(request.url);
  return (
    request.method === "GET" &&
    url.pathname === API_PATHS.version &&
    !url.search &&
    !request.body &&
    ![
      "authorization",
      "cookie",
      "range",
      "if-match",
      "if-none-match",
      "if-modified-since",
      "if-unmodified-since",
      "if-range",
      "cache-control",
      "pragma",
    ].some((h) => request.headers.has(h))
  );
}

async function bounded<T>(operation: (signal: AbortSignal) => Promise<T>, ms: number): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error("Cache budget exceeded"));
        }, ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function report(diagnostic: CacheDiagnostic, outcome: CacheOutcome) {
  try {
    diagnostic(outcome);
  } catch {
    /* diagnostic failure cannot affect API */
  }
}

async function readEntry(
  response: Response,
  now: number,
  signal: AbortSignal,
): Promise<VersionResponse | undefined> {
  if (!response.body) return;
  if (signal.aborted || response.status !== 200 || response.headers.has("set-cookie")) {
    void response.body.cancel().catch(() => undefined);
    return;
  }
  const reader = response.body.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  const buffer = new Uint8Array(MAX_CACHE_BYTES);
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (signal.aborted) return;
      if (done) break;
      if (size + value.byteLength > MAX_CACHE_BYTES) {
        cancel();
        return;
      }
      buffer.set(value, size);
      size += value.byteLength;
    }
    const entry: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(buffer.subarray(0, size)),
    );
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return;
    const { expiresAt, value } = entry as Record<string, unknown>;
    if (
      Object.keys(entry).length !== 2 ||
      typeof expiresAt !== "number" ||
      !Number.isSafeInteger(expiresAt) ||
      expiresAt <= now ||
      expiresAt > now + PUBLIC_VERSION_TTL_SECONDS * 1000
    )
      return;
    const parsed = versionResponseSchema.safeParse(value);
    // Only the current immutable build metadata is eligible, even if poisoned.
    if (parsed.success && parsed.data.version === APPLICATION_VERSION) return parsed.data;
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

interface Options {
  request: Request;
  environment: AppEnvironment;
  enabled: boolean;
  deadline: RequestDeadline;
  open: () => Promise<DataCache>;
  diagnostic: CacheDiagnostic;
  now?: () => number;
}

/** Named, data-only cache, behind all ordinary API middleware. No request headers are stored. */
export async function getPublicVersion(options: Options): Promise<VersionResponse> {
  const { request, environment, enabled, deadline, open, diagnostic, now = Date.now } = options;
  deadline.throwIfAborted();
  const current = createVersionResponse();
  if (!enabled || !isPublicVersionEligible(request) || deadline.remainingMs() < CACHE_BUDGET_MS) {
    report(diagnostic, "bypass");
    return current;
  }
  const key = publicVersionKey(environment);
  try {
    const cache = await bounded(() => open(), CACHE_BUDGET_MS);
    deadline.throwIfAborted();
    const hit = await bounded(
      (signal) => cache.match(key).then((r) => (r ? readEntry(r, now(), signal) : undefined)),
      CACHE_BUDGET_MS,
    );
    deadline.throwIfAborted();
    if (hit) {
      report(diagnostic, "hit");
      return hit;
    }
    report(diagnostic, "miss");
    if (deadline.remainingMs() >= CACHE_BUDGET_MS) {
      const body = JSON.stringify({
        expiresAt: now() + PUBLIC_VERSION_TTL_SECONDS * 1000,
        value: current,
      });
      await bounded(
        () =>
          cache.put(
            key,
            new Response(body, {
              headers: {
                "Content-Type": "application/json",
                "Cache-Control": "public, max-age=" + PUBLIC_VERSION_TTL_SECONDS,
              },
            }),
          ),
        CACHE_BUDGET_MS,
      );
    }
  } catch {
    deadline.throwIfAborted();
    report(diagnostic, "error");
  }
  return current;
}

/** Local data-center invalidation only; bump key revision for global logical invalidation. */
export async function invalidatePublicVersion(
  cache: DataCache,
  environment: AppEnvironment,
  diagnostic: CacheDiagnostic,
): Promise<boolean> {
  try {
    const deleted = await bounded(
      () => cache.delete(publicVersionKey(environment)),
      CACHE_BUDGET_MS,
    );
    report(diagnostic, "invalidation");
    return deleted;
  } catch {
    report(diagnostic, "error");
    return false;
  }
}
