import type { RequestDeadline } from "@/worker/lib/request/deadline";

import { MAX_OTLP_BODY_BYTES, type OtlpSignal } from "@/shared/schemas/otlp";

export { MAX_OTLP_BODY_BYTES, type OtlpSignal } from "@/shared/schemas/otlp";

/**
 * This port must decode, validate and privacy-filter OTLP before durable
 * acceptance. Raw unvalidated payloads must never be queued or forwarded.
 * The queue-backed implementation remains disabled until explicitly configured.
 */
export type OtlpAdmission = (
  signal: OtlpSignal,
  payload: Uint8Array,
  deadline: RequestDeadline,
) => Promise<"accepted" | "invalid" | "unavailable">;

// google.rpc.Status: field 1 (code), small nonnegative enum values.
// No free-form error messages or client data leave this boundary.
function statusResponse(status: number, code: number): Response {
  return new Response(new Uint8Array([8, code]), {
    status,
    headers: {
      "Content-Type": "application/x-protobuf",
      "Cache-Control": "no-store",
    },
  });
}

async function authorized(request: Request, token: string): Promise<boolean> {
  const header = request.headers.get("Authorization");
  // This is a dedicated collector token, never a cookie or a browser secret.
  if (
    request.headers.has("Cookie") ||
    request.headers.has("Origin") ||
    request.headers.has("Sec-Fetch-Site") ||
    !header ||
    !/^Bearer [A-Za-z0-9_-]{32,256}$/.test(header)
  ) {
    return false;
  }

  const encoder = new TextEncoder();
  const keyBytes = encoder.encode(token);
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
  const expected = await crypto.subtle.sign("HMAC", key, keyBytes);
  return crypto.subtle.verify("HMAC", key, expected, encoder.encode(header.slice(7)));
}

async function readBounded(
  request: Request,
  deadline: RequestDeadline,
): Promise<Uint8Array | undefined> {
  const length = request.headers.get("Content-Length");
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_OTLP_BODY_BYTES)) {
    return undefined;
  }
  if (!request.body) return new Uint8Array();

  const reader = request.body.getReader();
  const buffer = new Uint8Array(MAX_OTLP_BODY_BYTES);
  let size = 0;
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  deadline.signal.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      deadline.throwIfAborted();
      const { value, done } = await reader.read();
      deadline.throwIfAborted();
      if (done) break;
      if (size + value.byteLength > buffer.byteLength) {
        cancel();
        return undefined;
      }
      buffer.set(value, size);
      size += value.byteLength;
    }
    return buffer.slice(0, size);
  } finally {
    deadline.signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

export async function receiveOtlp(
  request: Request,
  signal: OtlpSignal,
  env: unknown,
  deadline: RequestDeadline,
  admission?: OtlpAdmission,
): Promise<Response> {
  const bindings = env as { OTLP_INGEST_TOKEN?: unknown } | undefined;
  const token = bindings?.OTLP_INGEST_TOKEN;
  if (!admission || typeof token !== "string" || !/^[A-Za-z0-9_-]{32,256}$/.test(token)) {
    return statusResponse(503, 14);
  }
  if (!(await authorized(request, token))) return statusResponse(401, 16);

  if (
    request.headers.get("Content-Type")?.trim().toLowerCase() !== "application/x-protobuf" ||
    !["", "identity"].includes(request.headers.get("Content-Encoding")?.trim().toLowerCase() ?? "")
  ) {
    return statusResponse(415, 3);
  }

  const payload = await readBounded(request, deadline);
  if (!payload) return statusResponse(413, 8);
  deadline.throwIfAborted();
  let result: Awaited<ReturnType<OtlpAdmission>>;
  try {
    result = await admission(signal, payload, deadline);
  } catch {
    deadline.throwIfAborted();
    return statusResponse(503, 14);
  }
  deadline.throwIfAborted();
  if (result === "invalid") return statusResponse(400, 3);
  if (result !== "accepted") return statusResponse(503, 14);

  // An empty protobuf Export*ServiceResponse represents full acceptance.
  // Acceptance by the durable queue does not establish Grafana delivery.
  return new Response(new Uint8Array(), {
    status: 200,
    headers: {
      "Content-Type": "application/x-protobuf",
      "Cache-Control": "no-store",
    },
  });
}
