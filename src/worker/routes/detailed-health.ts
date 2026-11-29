import { APPLICATION_VERSION, SERVICE_NAME } from "@/shared/constants/application";
import {
  detailedHealthResponseSchema,
  type DetailedHealthComponent,
  type DetailedHealthResponse,
} from "@/shared/schemas/system";

/**
 * An unauthenticated status endpoint must not reveal binding names, IDs,
 * resource names, KV keys/values, raw errors, or the cause of a failed probe.
 * The bindings below are inspected structurally; no production bindings are
 * added to Wrangler until real resources are approved.
 */
type D1ReadOnly = {
  prepare(query: string): {
    first(): Promise<unknown>;
  };
};
type KvReadOnly = {
  get(key: string): Promise<unknown>;
};
type HealthBindings = {
  DB?: D1ReadOnly;
  KV?: KvReadOnly;
  QUEUE?: unknown;
  OTLP_QUEUE?: unknown;
};

const MAX_PROBE_MS = 750;
const HEALTH_MARKER_KEY = "__endless_codex_health__";

function hasMethod(value: unknown, key: string): boolean {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as Record<string, unknown>)[key] === "function"
  );
}

/** A rejected/timed-out operation never leaks details or leaves a stray timer. */
async function probe(operation: () => Promise<unknown>): Promise<DetailedHealthComponent> {
  const started = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.resolve().then(operation),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error("Probe timed out")), MAX_PROBE_MS);
      }),
    ]);
    return {
      status: "ok",
      durationMs: Math.min(10_000, Math.max(0, Math.ceil(performance.now() - started))),
    };
  } catch {
    return {
      status: "unhealthy",
      durationMs: Math.min(10_000, Math.max(0, Math.ceil(performance.now() - started))),
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function bindingsFrom(value: unknown): HealthBindings {
  return typeof value === "object" && value !== null ? (value as HealthBindings) : {};
}

export async function createDetailedHealthResponse(
  environment: unknown,
): Promise<DetailedHealthResponse> {
  const bindings = bindingsFrom(environment);
  const runtime: DetailedHealthComponent = { status: "ok" };
  let database: DetailedHealthComponent = { status: "not_configured" };
  let kv: DetailedHealthComponent = { status: "not_configured" };
  let queues: DetailedHealthComponent = { status: "not_configured" };

  // Launch independent I/O together. Each probe has its own bounded timeout,
  // so a slow database cannot delay the start of the KV probe (or vice versa).
  // A timeout bounds the HTTP response, but does not cancel D1/KV operations:
  // these bindings do not expose a per-call AbortSignal here.
  const databaseCheck: Promise<DetailedHealthComponent> =
    bindings.DB === undefined
      ? Promise.resolve(database)
      : !hasMethod(bindings.DB, "prepare")
        ? Promise.resolve<DetailedHealthComponent>({ status: "unhealthy" })
        : probe(async () => {
            const statement = bindings.DB?.prepare("SELECT 1 AS ready");
            if (!statement || !hasMethod(statement, "first")) throw new Error("D1 unavailable");
            const result = await statement.first();
            if (
              typeof result !== "object" ||
              result === null ||
              !("ready" in result) ||
              result.ready !== 1
            ) {
              throw new Error("D1 readiness probe failed");
            }
          });

  const kvCheck: Promise<DetailedHealthComponent> =
    bindings.KV === undefined
      ? Promise.resolve(kv)
      : !hasMethod(bindings.KV, "get")
        ? Promise.resolve<DetailedHealthComponent>({ status: "unhealthy" })
        : (async () => {
            let marker: unknown;
            const result = await probe(async () => {
              marker = await bindings.KV?.get(HEALTH_MARKER_KEY);
            });
            return result.status === "ok" && (marker === null || marker === undefined)
              ? { ...result, status: "unknown" as const }
              : result;
          })();

  [database, kv] = await Promise.all([databaseCheck, kvCheck]);

  if (bindings.QUEUE !== undefined || bindings.OTLP_QUEUE !== undefined) {
    // A producer binding does not tell us whether consumers are processing.
    // Never enqueue, receive, or acknowledge messages during a public check.
    queues = { status: "unknown" };
  }

  const checks = { runtime, database, kv, queues };
  const statuses = Object.values(checks).map((component) => component.status);
  const status: DetailedHealthResponse["status"] = statuses.includes("unhealthy")
    ? "unhealthy"
    : statuses.some((current) => current === "unknown" || current === "degraded")
      ? "degraded"
      : "healthy";

  return detailedHealthResponseSchema.parse({
    status,
    service: SERVICE_NAME,
    version: APPLICATION_VERSION,
    timestamp: new Date().toISOString(),
    checks,
  });
}
