import { APPLICATION_VERSION, SERVICE_NAME } from "@/shared/constants/application";

export type FrontendEnvironment = "development" | "test" | "staging" | "production";

const environments = new Set<string>(["development", "test", "staging", "production"]);

function isFrontendEnvironment(value: unknown): value is FrontendEnvironment {
  return typeof value === "string" && environments.has(value);
}

export interface FaroPolicyOptions {
  readonly enabled: unknown;
  readonly url: unknown;
  readonly consent: boolean;
  readonly platform: "web" | "desktop";
  readonly environment: FrontendEnvironment;
}

export interface FaroPolicy {
  readonly url: string;
  readonly app: {
    readonly name: string;
    readonly version: string;
    readonly environment: FrontendEnvironment;
  };
}

/** Build-time enablement alone is not end-user consent. No network calls here. */
export function resolveFaroPolicy(options: FaroPolicyOptions): FaroPolicy | null {
  if (
    options.enabled !== "true" ||
    options.consent !== true ||
    options.platform !== "web" ||
    !isFrontendEnvironment(options.environment) ||
    typeof options.url !== "string" ||
    options.url.length > 2048
  ) {
    return null;
  }
  try {
    const url = new URL(options.url);
    // Initially support Grafana Cloud collectors only, not arbitrary proxies.
    if (
      url.protocol !== "https:" ||
      !url.hostname.endsWith(".grafana.net") ||
      url.port ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/collect(?:\/[A-Za-z0-9_-]+)?\/?$/.test(url.pathname)
    ) {
      return null;
    }
    return Object.freeze({
      url: url.href,
      app: Object.freeze({
        name: `${SERVICE_NAME}-web`,
        version: APPLICATION_VERSION,
        environment: options.environment,
      }),
    });
  } catch {
    return null;
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

const vitals = ["cls", "fcp", "inp", "lcp", "ttfb"] as const;

export interface SafeFaroMeasurement {
  readonly payload: {
    type: "web-vitals";
    values: Record<string, number>;
    timestamp: string;
  };
  readonly meta: { app: FaroPolicy["app"] };
}

/**
 * Adapter for Faro's beforeSend hook. Rebuild a measurement from an allowlist.
 * Drop logs, exceptions, traces, session/replay/events and all attribution data.
 * Recheck consent on each item; the SDK integration must also pause on revocation.
 */
export function sanitizeFaroMeasurement(
  item: unknown,
  policy: FaroPolicy | null,
  consent: boolean,
): SafeFaroMeasurement | null {
  if (!policy || consent !== true) return null;
  const input = record(item);
  const payload = record(input?.payload);
  const values = record(payload?.values);
  if (input?.type !== "measurement" || payload?.type !== "web-vitals" || !values) {
    return null;
  }
  const safeValues: Record<string, number> = {};
  for (const name of vitals) {
    const value = values[name];
    const limit = name === "cls" ? 100 : 600_000;
    if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= limit) {
      safeValues[name] = value;
    }
  }
  if (Object.keys(safeValues).length === 0) return null;

  return {
    payload: { type: "web-vitals", values: safeValues, timestamp: new Date().toISOString() },
    meta: { app: policy.app },
  };
}
