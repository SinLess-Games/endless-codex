import { z } from "zod";
import type { OtlpSignal } from "@/shared/schemas/otlp";

const flag = z.enum(["true", "false"]).default("false");
const configSchema = z.strictObject({
  OTLP_QUEUE_ENABLED: flag,
  OTLP_METRICS_ENABLED: flag,
  OTLP_LOGS_ENABLED: flag,
  OTLP_TRACES_ENABLED: flag,
  GRAFANA_OTLP_ENDPOINT: z.string().max(256),
  GRAFANA_OTLP_INSTANCE_ID: z.string().regex(/^[0-9]{1,32}$/),
  GRAFANA_OTLP_TOKEN: z.string().regex(/^[!-~]{1,4096}$/),
});

export interface OtlpDeliveryConfig {
  endpoint: string;
  authorization: string;
  signals: Readonly<Record<OtlpSignal, boolean>>;
}

export function readOtlpDeliveryConfig(env: unknown): OtlpDeliveryConfig | undefined {
  if (typeof env !== "object" || env === null) return undefined;
  const input = env as Record<string, unknown>;
  const parsed = configSchema.safeParse(
    Object.fromEntries(Object.keys(configSchema.shape).map((key) => [key, input[key]])),
  );
  if (!parsed.success || parsed.data.OTLP_QUEUE_ENABLED !== "true") return undefined;
  const data = parsed.data;
  // Only operator-configured Grafana Cloud gateways; no alternate port, query,
  // fragment, userinfo or request-controlled destination.
  if (
    !/^https:\/\/otlp-gateway-[a-z0-9-]+\.grafana\.net\/otlp\/?$/.test(data.GRAFANA_OTLP_ENDPOINT)
  )
    return undefined;
  const signals = {
    metrics: data.OTLP_METRICS_ENABLED === "true",
    logs: data.OTLP_LOGS_ENABLED === "true",
    traces: data.OTLP_TRACES_ENABLED === "true",
  };
  if (!Object.values(signals).some(Boolean)) return undefined;
  return {
    endpoint: data.GRAFANA_OTLP_ENDPOINT.replace(/\/$/, ""),
    authorization: "Basic " + btoa(data.GRAFANA_OTLP_INSTANCE_ID + ":" + data.GRAFANA_OTLP_TOKEN),
    signals,
  };
}

export type DeliveryResult =
  | { outcome: "sent" | "partial" | "ambiguous" | "rejected"; status?: number }
  | { outcome: "retry"; delaySeconds?: number; status?: number };

const MAX_RESPONSE_BYTES = 4096;
export const MAX_RETRY_DELAY_SECONDS = 3600;

export function retryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const seconds = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - now) / 1000;
  if (!Number.isFinite(seconds) || seconds < 0) return undefined;
  return Math.max(1, Math.min(MAX_RETRY_DELAY_SECONDS, Math.ceil(seconds)));
}

// The three Export*ServiceResponse messages share the same wire layout.
// Only inspect the rejected count and presence of a warning; discard text.
export function classifyOtlpResponse(bytes: Uint8Array): "sent" | "partial" | "ambiguous" {
  if (bytes.length > MAX_RESPONSE_BYTES) return "ambiguous";
  if (!bytes.length) return "sent";
  let offset = 0;
  const read = () => {
    let value = 0n;
    for (let i = 0; i < 10; i++) {
      if (offset >= bytes.length) throw new Error();
      const byte = bytes[offset++];
      if (i === 9 && byte > 1) throw new Error();
      value |= BigInt(byte & 127) << BigInt(i * 7);
      if (byte < 128) return value;
    }
    throw new Error();
  };
  try {
    if (read() !== 10n) return "ambiguous";
    const size = read();
    if (size !== BigInt(bytes.length - offset)) return "ambiguous";
    let rejected = 0n;
    let warning = false;
    const seen = new Set<bigint>();
    while (offset < bytes.length) {
      const tag = read();
      if (seen.has(tag)) return "ambiguous";
      seen.add(tag);
      if (tag === 8n) {
        rejected = read();
        if (rejected > 128n) return "ambiguous";
      } else if (tag === 18n) {
        const length = read();
        if (length > BigInt(bytes.length - offset)) return "ambiguous";
        warning = length > 0n;
        offset += Number(length);
      } else return "ambiguous";
    }
    return rejected > 0n || warning ? "partial" : "sent";
  } catch {
    return "ambiguous";
  }
}

async function boundedResponse(
  response: Response,
  signal: AbortSignal,
): Promise<Uint8Array | undefined> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const output = new Uint8Array(MAX_RESPONSE_BYTES);
  let size = 0;
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return output.slice(0, size);
      if (size + value.length > output.length) {
        void reader.cancel().catch(() => undefined);
        return undefined;
      }
      output.set(value, size);
      size += value.length;
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

export async function deliverOtlp(
  config: OtlpDeliveryConfig,
  signal: OtlpSignal,
  payload: Uint8Array,
  send: typeof fetch = fetch,
): Promise<DeliveryResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  let response: Response | undefined;
  try {
    if (!config.signals[signal]) return { outcome: "rejected" };
    response = await send(config.endpoint + "/v1/" + signal, {
      method: "POST",
      redirect: "manual",
      headers: {
        Authorization: config.authorization,
        "Content-Type": "application/x-protobuf",
      },
      signal: controller.signal,
      body: Uint8Array.from(payload),
    });
    // Grafana Cloud's Loki OTLP gateway returned 204 for a log batch whose
    // exact timestamp and trace/span IDs were independently retrieved in Loki.
    // Keep this gateway-specific exception restricted to logs; standard OTLP
    // full/partial success is still HTTP 200 with a protobuf response.
    if (signal === "logs" && response.status === 204) return { outcome: "sent" };
    if (response.status === 200) {
      if (
        response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !==
        "application/x-protobuf"
      ) {
        void response.body?.cancel().catch(() => undefined);
        return { outcome: "ambiguous" };
      }
      const body = await boundedResponse(response, controller.signal);
      return { outcome: body ? classifyOtlpResponse(body) : "ambiguous" };
    }
    void response.body?.cancel().catch(() => undefined);
    if ([429, 502, 503, 504].includes(response.status)) {
      return {
        outcome: "retry",
        delaySeconds: retryAfter(response.headers.get("Retry-After")),
        status: response.status,
      };
    }
    return { outcome: "rejected", status: response.status };
  } catch {
    // A success status with an unreadable body may already have been accepted.
    // Do not blindly resend; record a fixed ambiguous outcome instead.
    return { outcome: response?.status === 200 ? "ambiguous" : "retry" };
  } finally {
    clearTimeout(timer);
  }
}
