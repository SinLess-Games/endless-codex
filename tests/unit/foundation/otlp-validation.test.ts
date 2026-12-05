import { describe, expect, it, vi } from "vitest";
import { createApp } from "@/worker/app";
import { API_PATHS } from "@/shared/constants/api";
import { APPLICATION_VERSION, SERVICE_NAME } from "@/shared/constants/application";
import {
  createValidatedOtlpAdmission,
  validateOtlpPayload,
} from "@/worker/lib/observability/otlp-validation";
import {
  classifyOtlpResponse,
  deliverOtlp,
  readOtlpDeliveryConfig,
  retryAfter,
} from "@/worker/lib/observability/otlp-delivery";
import {
  consumeOtlpBatch,
  OTLP_QUEUE_NAME,
  DEV_OTLP_QUEUE_NAME,
  createQueueOtlpAdmission,
} from "@/worker/lib/observability/otlp-queue";
import { createDeadline } from "@/worker/lib/request/deadline";
import { encodeBillingReviewWarning } from "@/worker/lib/observability/request-measurements";
import {
  BILLING_REVIEW_QUEUED_EVENT,
  MAX_OTLP_BODY_BYTES,
  type OtlpSignal,
} from "@/shared/schemas/otlp";

const now = 1_800_000_000_000;
const encoder = new TextEncoder();
const bytes = (...parts: (number | Uint8Array)[]) =>
  Uint8Array.from(parts.flatMap((part) => (typeof part === "number" ? [part] : Array.from(part))));

function varint(value: number): Uint8Array {
  const parts = [];
  do {
    const digit = value % 128;
    value = Math.floor(value / 128);
    parts.push(digit + (value ? 128 : 0));
  } while (value);
  return Uint8Array.from(parts);
}

function message(number: number, value: Uint8Array) {
  return bytes(varint(number * 8 + 2), varint(value.length), value);
}
const text = (number: number, value: string) => message(number, encoder.encode(value));
const integer = (number: number, value: number) => bytes(varint(number * 8), varint(value));
function fixed(number: number, value: bigint | number) {
  const raw = new Uint8Array(8);
  const view = new DataView(raw.buffer);
  if (typeof value === "bigint") view.setBigUint64(0, value, true);
  else view.setFloat64(0, value, true);
  return bytes(varint(number * 8 + 1), raw);
}
const time = (number: number, ms = now) => fixed(number, BigInt(ms) * 1_000_000n);
const attr = (number: number, key: string, value: string | number) =>
  message(
    number,
    bytes(text(1, key), message(2, typeof value === "string" ? text(1, value) : integer(3, value))),
  );

const resource = bytes(
  attr(1, "service.name", SERVICE_NAME),
  attr(1, "service.version", APPLICATION_VERSION),
  attr(1, "deployment.environment.name", "test"),
);
function batch(record: Uint8Array, resourceData = resource, scopeData = text(1, SERVICE_NAME)) {
  return message(
    1,
    bytes(message(1, resourceData), message(2, bytes(message(1, scopeData), message(2, record)))),
  );
}

function gauge(extra = new Uint8Array(), value = 0.25, ms = now) {
  return bytes(
    text(1, "endless_codex.http.request.duration"),
    text(3, "s"),
    message(
      5,
      message(1, bytes(time(3, ms), fixed(4, value), attr(7, "http.request.method", "GET"), extra)),
    ),
  );
}
function counter(value = 3n, temporality = 1) {
  return bytes(
    text(1, "endless_codex.http.requests"),
    text(3, "1"),
    message(
      7,
      bytes(
        message(1, bytes(time(2, now - 1000), time(3), fixed(6, value))),
        integer(2, temporality),
        integer(3, 1),
      ),
    ),
  );
}
function log(extra = new Uint8Array(), event = "http.request.completed", ms = now) {
  return bytes(
    time(1, ms),
    integer(2, 9),
    text(3, "INFO"),
    message(5, text(1, event)),
    attr(6, "http.response.status_code", 200),
    extra,
  );
}
function span(extra = new Uint8Array(), name = "GET /api/v1/health", end = now) {
  return bytes(
    message(1, new Uint8Array(16).fill(1)),
    message(2, new Uint8Array(8).fill(2)),
    text(5, name),
    integer(6, 2),
    time(7, now - 100),
    time(8, end),
    extra,
  );
}

describe("restricted OTLP validation profile", () => {
  const valid = (signal: OtlpSignal, record: Uint8Array) =>
    validateOtlpPayload(signal, batch(record), now);

  it("allows an internal fixed sandbox warning, not a public or attributed record", () => {
    const payload = encodeBillingReviewWarning("test", now);
    expect(validateOtlpPayload("logs", payload, now, undefined, "test", true)).toBe(true);
    expect(validateOtlpPayload("logs", payload, now, undefined, "test")).toBe(false);
    expect(validateOtlpPayload("logs", payload, now, undefined, "production", true)).toBe(false);
    const attributed = batch(
      bytes(
        time(1),
        integer(2, 13),
        message(5, text(1, BILLING_REVIEW_QUEUED_EVENT)),
        attr(6, "http.route", "/api/v1/otlp/logs"),
      ),
    );
    expect(validateOtlpPayload("logs", attributed, now, undefined, "test", true)).toBe(false);
  });

  it("accepts reviewed gauges, delta counters, structured logs and spans", () => {
    expect(valid("metrics", gauge())).toBe(true);
    expect(valid("metrics", counter())).toBe(true);
    expect(valid("logs", log())).toBe(true);
    expect(valid("traces", span())).toBe(true);
  });

  it("rejects empty, truncated, malformed, oversized and cross-signal messages", () => {
    for (const payload of [
      new Uint8Array(),
      bytes(10, 0),
      bytes(10, 128),
      bytes(0),
      bytes(10, 128, 0),
      bytes(10, 255, 255, 255, 255, 16),
      batch(gauge()).slice(0, -1),
      new Uint8Array(MAX_OTLP_BODY_BYTES + 1),
    ])
      expect(validateOtlpPayload("metrics", payload, now)).toBe(false);
    expect(valid("traces", log())).toBe(false);
    expect(valid("logs", gauge())).toBe(false);
  });

  it("rejects unreviewed resources, scope names, attributes and duplicate keys", () => {
    for (const extra of [
      attr(1, "user.id", "private"),
      attr(1, "service.name", SERVICE_NAME),
      attr(1, "__proto__", "private"),
    ])
      expect(validateOtlpPayload("metrics", batch(gauge(), bytes(resource, extra)), now)).toBe(
        false,
      );
    expect(
      validateOtlpPayload("metrics", batch(gauge(), resource, text(1, "unreviewed")), now),
    ).toBe(false);
    expect(valid("metrics", gauge(attr(7, "http.request.method", "GET")))).toBe(false);
    expect(valid("metrics", gauge(attr(7, "http.route", "/users/private")))).toBe(false);
    expect(valid("metrics", gauge(attr(7, "authorization", "private")))).toBe(false);
    expect(valid("logs", log(attr(6, "http.response.status_code", 999)))).toBe(false);
  });

  it("rejects unsupported metric types, values, flags and time windows", () => {
    expect(valid("metrics", gauge(new Uint8Array(), NaN))).toBe(false);
    expect(valid("metrics", gauge(new Uint8Array(), -1))).toBe(false);
    expect(valid("metrics", gauge(new Uint8Array(), 1, now - 86_400_001))).toBe(false);
    expect(valid("metrics", gauge(new Uint8Array(), 1, now + 300_001))).toBe(false);
    expect(valid("metrics", counter(3n, 2))).toBe(false);
    expect(valid("metrics", counter(1_000_000_001n))).toBe(false);
    expect(valid("metrics", gauge(integer(8, 1)))).toBe(false);
    expect(valid("metrics", bytes(gauge(), text(1, "endless_codex.http.request.duration")))).toBe(
      false,
    );
    expect(
      valid("metrics", bytes(text(1, "arbitrary.metric"), text(3, "s"), message(5, bytes()))),
    ).toBe(false);
  });

  it("rejects free-form logs, conflicting event names, trace state and span events", () => {
    expect(valid("logs", log(new Uint8Array(), "private message"))).toBe(false);
    expect(valid("logs", log(text(12, "http.request.failed")))).toBe(false);
    expect(valid("logs", log(message(9, new Uint8Array(16).fill(1))))).toBe(false);
    expect(valid("traces", span(text(3, "private")))).toBe(false);
    expect(valid("traces", span(message(11, bytes())))).toBe(false);
    expect(valid("traces", span(message(15, text(2, "private"))))).toBe(false);
    expect(valid("traces", span(new Uint8Array(), "GET /users/private"))).toBe(false);
    expect(valid("traces", span(new Uint8Array(), "GET /api/v1/health", now - 101))).toBe(false);
    expect(valid("traces", span(message(4, new Uint8Array(8))))).toBe(false);
  });

  it("bounds repeated records and rejects an entire batch when a later record fails", () => {
    const group = (records: Uint8Array[]) =>
      message(
        2,
        bytes(message(1, text(1, SERVICE_NAME)), ...records.map((record) => message(2, record))),
      );
    const payload = (...groups: Uint8Array[]) => message(1, bytes(message(1, resource), ...groups));
    expect(validateOtlpPayload("logs", payload(group(Array(65).fill(log()))), now)).toBe(false);
    expect(
      validateOtlpPayload("logs", payload(group([log(), log(new Uint8Array(), "private")])), now),
    ).toBe(false);
    expect(
      validateOtlpPayload("logs", payload(...Array(3).fill(group(Array(43).fill(log())))), now),
    ).toBe(false);
  });
});

describe("OTLP wire format boundaries", () => {
  const valid = (signal: OtlpSignal, record: Uint8Array) =>
    validateOtlpPayload(signal, batch(record), now);
  const fixed32 = (field: number, value: number) => {
    const raw = new Uint8Array(4);
    new DataView(raw.buffer).setUint32(0, value, true);
    return bytes(varint(field * 8 + 5), raw);
  };
  it("accepts reviewed optional trace fields and rejects invalid flag combinations", () => {
    const parent = message(4, new Uint8Array(8).fill(3));
    for (const flags of [0, 1, 0x100, 0x301])
      expect(
        valid("traces", span(bytes(parent, message(15, integer(3, 2)), fixed32(16, flags)))),
      ).toBe(true);
    expect(valid("traces", span(message(15, bytes())))).toBe(true);
    for (const flags of [2, 0x200, 0x400])
      expect(valid("traces", span(fixed32(16, flags)))).toBe(false);
    expect(valid("traces", span(message(15, integer(3, 3))))).toBe(false);
    expect(valid("traces", span(message(4, bytes(1))))).toBe(false);
    const trace = (kind: number) =>
      bytes(
        message(1, new Uint8Array(16).fill(1)),
        message(2, new Uint8Array(8).fill(2)),
        text(5, "GET /api/v1/health"),
        integer(6, kind),
        time(7),
        time(8),
      );
    expect(valid("traces", trace(5))).toBe(true);
    expect(valid("traces", trace(6))).toBe(false);
  });
  it("checks log event/body agreement, severity, timestamp, IDs and flags", () => {
    const event = "http.request.completed";
    const base = bytes(time(1), integer(2, 9));
    expect(valid("logs", bytes(base, text(12, event)))).toBe(true);
    expect(
      valid(
        "logs",
        log(
          bytes(
            text(12, event),
            time(11),
            fixed32(8, 1),
            message(9, new Uint8Array(16).fill(1)),
            message(10, new Uint8Array(8).fill(2)),
          ),
        ),
      ),
    ).toBe(true);
    for (const record of [
      base,
      bytes(time(1), integer(2, 0), text(12, event)),
      bytes(time(1), integer(2, 25), text(12, event)),
      bytes(base, text(3, "OTHER"), text(12, event)),
      log(time(11, now + 300001)),
      log(fixed32(8, 2)),
      log(message(10, new Uint8Array(8).fill(2))),
      log(bytes(message(9, new Uint8Array(16)), message(10, new Uint8Array(8).fill(2)))),
      log(message(12, bytes(255))),
      log(text(12, "")),
    ])
      expect(valid("logs", record)).toBe(false);
    expect(
      validateOtlpPayload(
        "logs",
        batch(log(), resource, bytes(text(1, SERVICE_NAME), text(2, APPLICATION_VERSION))),
        now,
      ),
    ).toBe(true);
    expect(
      validateOtlpPayload(
        "logs",
        batch(log(), resource, bytes(text(1, SERVICE_NAME), text(2, "other"))),
        now,
      ),
    ).toBe(false);
    expect(validateOtlpPayload("logs", batch(log()), -1)).toBe(false);
    expect(validateOtlpPayload("logs", batch(log()), NaN)).toBe(false);
  });
  it("requires one value and valid time/temporality for every metric point", () => {
    const point = (body: Uint8Array, sum = false) =>
      bytes(
        text(1, sum ? "endless_codex.http.requests" : "endless_codex.http.request.duration"),
        text(3, sum ? "1" : "s"),
        message(
          sum ? 7 : 5,
          bytes(message(1, body), ...(sum ? [integer(2, 1), integer(3, 1)] : [])),
        ),
      );
    expect(valid("metrics", point(bytes(time(3), fixed(6, 3n))))).toBe(true);
    expect(valid("metrics", point(bytes(time(2, now - 1000), time(3), fixed(4, 3)), true))).toBe(
      true,
    );
    for (const p of [
      point(bytes(time(3), fixed(4, 86401))),
      point(bytes(time(3), fixed(4, 3)), true),
      point(bytes(time(2, now + 1), time(3), fixed(4, 3))),
      point(bytes(time(3), fixed(4, 3), fixed(6, 3n))),
      point(time(3)),
      point(bytes(time(2), time(3), fixed(4, 0.5)), true),
      point(bytes(time(3, 0), fixed(4, 1))),
      bytes(
        text(1, "endless_codex.http.requests"),
        text(3, "1"),
        message(5, message(1, bytes(time(3), fixed(4, 1)))),
      ),
      bytes(
        text(1, "endless_codex.http.request.duration"),
        text(3, "s"),
        message(5, bytes()),
        message(7, bytes()),
      ),
    ])
      expect(valid("metrics", p)).toBe(false);
  });
  it("rejects malformed and ambiguous partial-success responses", () => {
    for (const body of [
      bytes(8, 1),
      bytes(10, 3, 8, 1),
      bytes(10, 4, 8, 1, 8, 1),
      bytes(10, 3, 8, 129, 1),
      bytes(10, 2, 18, 1),
      bytes(10, 2, 24, 0),
      new Uint8Array(4097),
      bytes(10, 1, 128),
    ])
      expect(classifyOtlpResponse(body)).toBe("ambiguous");
    expect(classifyOtlpResponse(bytes(10, 2, 18, 0))).toBe("sent");
    expect(classifyOtlpResponse(bytes(10, 3, 18, 1, 65))).toBe("partial");
    expect(retryAfter(null, now)).toBeUndefined();
    expect(retryAfter("nonsense", now)).toBeUndefined();
    expect(retryAfter(new Date(now - 1000).toUTCString(), now)).toBeUndefined();
  });
});

describe("validated OTLP admission", () => {
  const token = "test-collector-token-0123456789abcdef";
  const env = { APP_ENV: "test", OTLP_INGEST_TOKEN: token } as never;
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/x-protobuf" };
  const freshLog = () => batch(log(new Uint8Array(), "http.request.completed", Date.now()));

  it("rejects invalid input without enqueueing and acknowledges only successful enqueue", async () => {
    const enqueue = vi.fn().mockResolvedValue(undefined);
    const app = createApp(undefined, () => {}, createValidatedOtlpAdmission(enqueue));
    const send = (body: Uint8Array) =>
      app.request(API_PATHS.otlpLogs, { method: "POST", headers, body }, env);
    expect((await send(bytes(10, 0))).status).toBe(400);
    expect(enqueue).not.toHaveBeenCalled();
    const payload = freshLog();
    expect((await send(payload)).status).toBe(200);
    expect(enqueue).toHaveBeenCalledWith("logs", payload, expect.anything());
    enqueue.mockRejectedValueOnce(new Error("private upstream error"));
    expect((await send(payload)).status).toBe(503);
  });

  it("does not enqueue after cancellation", async () => {
    const enqueue = vi.fn().mockResolvedValue(undefined);
    const controller = new AbortController();
    const deadline = createDeadline(1000, controller.signal);
    try {
      controller.abort();
      await expect(
        createValidatedOtlpAdmission(enqueue)("logs", freshLog(), deadline),
      ).rejects.toThrow();
      expect(enqueue).not.toHaveBeenCalled();
    } finally {
      deadline.dispose();
    }
  });
});

describe("OTLP queue and Grafana delivery", () => {
  const token = "test-collector-token-0123456789abcdef";
  const configEnv = {
    APP_ENV: "test",
    OTLP_INGEST_TOKEN: token,
    OTLP_QUEUE_ENABLED: "true",
    OTLP_LOGS_ENABLED: "true",
    GRAFANA_OTLP_ENDPOINT: "https://otlp-gateway-prod-us-east-0.grafana.net/otlp",
    GRAFANA_OTLP_INSTANCE_ID: "12345",
    GRAFANA_OTLP_TOKEN: "fake-test-token",
  };
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/x-protobuf" };
  const freshLog = () => batch(log(new Uint8Array(), "http.request.completed", Date.now()));
  const success = (body = new Uint8Array()) =>
    new Response(body, { status: 200, headers: { "Content-Type": "application/x-protobuf" } });
  const envelope = (payload = freshLog()) => ({
    version: 1,
    signal: "logs",
    acceptedAt: Date.now(),
    payload: btoa(String.fromCharCode(...payload)),
  });
  const item = (body: unknown = envelope(), attempts = 1) => ({
    body,
    attempts,
    ack: vi.fn(),
    retry: vi.fn(),
  });
  const queue = (...messages: ReturnType<typeof item>[]) => ({
    queue: OTLP_QUEUE_NAME,
    messages,
  });

  it("fails closed without valid configuration and rejects untrusted gateway URLs", () => {
    for (const endpoint of [
      "http://otlp-gateway-prod-us-east-0.grafana.net/otlp",
      "https://otlp-gateway-prod-us-east-0.grafana.net.evil.test/otlp",
      "https://otlp-gateway-prod-us-east-0.grafana.net/otlp?secret=foo",
      "https://otlp-gateway-prod-us-east-0.grafana.net:443/otlp",
      "https://user@otlp-gateway-prod-us-east-0.grafana.net/otlp",
    ])
      expect(
        readOtlpDeliveryConfig({ ...configEnv, GRAFANA_OTLP_ENDPOINT: endpoint }),
      ).toBeUndefined();
    expect(readOtlpDeliveryConfig({ ...configEnv, OTLP_QUEUE_ENABLED: "false" })).toBeUndefined();
    expect(readOtlpDeliveryConfig({ ...configEnv, GRAFANA_OTLP_TOKEN: "" })).toBeUndefined();
    expect(readOtlpDeliveryConfig({ ...configEnv, OTLP_LOGS_ENABLED: "yes" })).toBeUndefined();
  });

  it("validates before writing a versioned envelope and never acknowledges queue failure", async () => {
    const send = vi.fn().mockResolvedValue(undefined);
    const app = createApp(undefined, () => {});
    const env = { ...configEnv, OTLP_QUEUE: { send } } as never;
    const request = (body: Uint8Array, path = API_PATHS.otlpLogs) =>
      app.request(path, { method: "POST", headers, body }, env);
    const payload = freshLog();
    expect((await request(bytes(10, 0))).status).toBe(400);
    expect((await request(encodeBillingReviewWarning("test"))).status).toBe(400);
    expect((await request(payload, API_PATHS.otlpMetrics)).status).toBe(503);
    expect(send).not.toHaveBeenCalled();
    expect((await request(payload)).status).toBe(200);
    expect(send).toHaveBeenCalledWith(
      {
        version: 1,
        signal: "logs",
        acceptedAt: expect.any(Number),
        payload: envelope(payload).payload,
      },
      { contentType: "json" },
    );
    send.mockRejectedValueOnce(new Error("private upstream error"));
    expect((await request(payload)).status).toBe(503);
  });

  it("rejects cross-environment payloads at admission and queue consumption", async () => {
    const enqueue = vi.fn().mockResolvedValue(undefined);
    const app = createApp(undefined, () => {});
    const env = {
      ...configEnv,
      APP_ENV: "development",
      OTLP_QUEUE: { send: enqueue },
    } as never;
    const response = await app.request(
      API_PATHS.otlpLogs,
      {
        method: "POST",
        headers,
        body: freshLog(),
      },
      env,
    );
    expect(response.status).toBe(400);
    expect(enqueue).not.toHaveBeenCalled();

    const message = item();
    const send = vi.fn<typeof fetch>();
    const sink = vi.fn();
    await consumeOtlpBatch(queue(message), { ...configEnv, APP_ENV: "production" }, send, sink);
    expect(send).not.toHaveBeenCalled();
    expect(message.ack).toHaveBeenCalledOnce();
    expect(sink).toHaveBeenCalledWith("invalid");
  });

  it("forwards validated bytes to only the configured signal endpoint", async () => {
    const payload = freshLog();
    const message = item(envelope(payload));
    const send = vi.fn<typeof fetch>().mockResolvedValue(success());
    await consumeOtlpBatch(queue(message), configEnv, send, vi.fn());
    expect(send).toHaveBeenCalledWith(
      configEnv.GRAFANA_OTLP_ENDPOINT + "/v1/logs",
      expect.objectContaining({
        method: "POST",
        redirect: "manual",
        body: payload,
        headers: {
          Authorization: "Basic " + btoa("12345:fake-test-token"),
          "Content-Type": "application/x-protobuf",
        },
      }),
    );
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
  });

  it("drops invalid, expired or tampered messages without exporting", async () => {
    const messages = [
      item({ ...envelope(), extra: "private" }),
      item({ ...envelope(), acceptedAt: Date.now() - 86400001 }),
      item(envelope(bytes(10, 0))),
      item({ ...envelope(), payload: "AB==" }),
      item({ ...envelope(), signal: "traces" }),
    ];
    const send = vi.fn<typeof fetch>();
    const sink = vi.fn();
    await consumeOtlpBatch(queue(...messages), configEnv, send, sink);
    expect(send).not.toHaveBeenCalled();
    for (const message of messages) expect(message.ack).toHaveBeenCalledOnce();
    expect(sink.mock.calls.flat()).toEqual(["invalid", "expired", "invalid", "invalid", "invalid"]);
  });

  it("retries disabled or missing delivery configuration without sending", async () => {
    const message = item();
    const send = vi.fn<typeof fetch>();
    await consumeOtlpBatch(
      queue(message),
      { ...configEnv, OTLP_QUEUE_ENABLED: "false" },
      send,
      vi.fn(),
    );
    expect(send).not.toHaveBeenCalled();
    expect(message.retry).toHaveBeenCalledWith({ delaySeconds: 15 });
    expect(message.ack).not.toHaveBeenCalled();
  });

  it("honors retry-after, backs off, and acknowledges permanent and partial outcomes separately", async () => {
    const messages = [item(), item(envelope(), 3), item(), item(), item()];
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response("secret", { status: 429, headers: { "Retry-After": "90" } }),
      )
      .mockRejectedValueOnce(new Error("private network error"))
      .mockResolvedValueOnce(new Response("secret", { status: 400 }))
      .mockResolvedValueOnce(success(bytes(10, 2, 8, 1)))
      .mockResolvedValueOnce(success(bytes(10, 8)));
    const sink = vi.fn();
    await consumeOtlpBatch(queue(...messages), configEnv, send, sink);
    expect(messages[0].retry).toHaveBeenCalledWith({ delaySeconds: 90 });
    expect(messages[1].retry).toHaveBeenCalledWith({ delaySeconds: 60 });
    for (const message of messages.slice(2)) {
      expect(message.ack).toHaveBeenCalledOnce();
      expect(message.retry).not.toHaveBeenCalled();
    }
    expect(sink.mock.calls.map(([outcome]) => outcome)).toEqual([
      "retry",
      "retry",
      "rejected",
      "partial",
      "ambiguous",
    ]);
    expect(sink).toHaveBeenCalledWith("retry", { signal: "logs", status: 429 });
    expect(sink).toHaveBeenCalledWith("rejected", { signal: "logs", status: 400 });
    expect(JSON.stringify(sink.mock.calls)).not.toContain("secret");
  });

  it("classifies protocol responses and retries only OTLP transient HTTP status codes", async () => {
    expect(classifyOtlpResponse(bytes())).toBe("sent");
    expect(classifyOtlpResponse(bytes(10, 0))).toBe("sent");
    expect(classifyOtlpResponse(bytes(10, 3, 18, 1, 65))).toBe("partial");
    expect(classifyOtlpResponse(bytes(10, 2, 8, 255))).toBe("ambiguous");
    expect(classifyOtlpResponse(new Uint8Array(4097))).toBe("ambiguous");
    expect(retryAfter("99999")).toBe(3600);
    expect(retryAfter(new Date(100000).toUTCString(), 0)).toBe(100);
    expect(retryAfter("bad")).toBeUndefined();
    const config = readOtlpDeliveryConfig(configEnv)!;
    for (const status of [429, 502, 503, 504, 400, 401, 403, 500, 302]) {
      const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }));
      const result = await deliverOtlp(config, "logs", freshLog(), send);
      expect(result.outcome).toBe([429, 502, 503, 504].includes(status) ? "retry" : "rejected");
    }
  });

  it("accepts Grafana Loki's verified empty 204 without retry or false rejection", async () => {
    const config = readOtlpDeliveryConfig(configEnv)!;
    const send = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response(null, { status: 204 }));
    expect(await deliverOtlp(config, "logs", freshLog(), send)).toEqual({ outcome: "sent" });
    for (const signal of ["metrics", "traces"] as const) {
      expect(
        await deliverOtlp(
          { ...config, signals: { metrics: true, logs: true, traces: true } },
          signal,
          freshLog(),
          send,
        ),
      ).toEqual({
        outcome: "rejected",
        status: 204,
      });
    }
    const message = item();
    const sink = vi.fn();
    await consumeOtlpBatch(queue(message), configEnv, send, sink);
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
    expect(sink).not.toHaveBeenCalled();
  });

  it("cancels a stalled success body and does not resend an ambiguous acknowledgement", async () => {
    vi.useFakeTimers();
    try {
      const cancel = vi.fn();
      const stream = new ReadableStream<Uint8Array>({ cancel });
      const send = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(stream, {
          status: 200,
          headers: { "Content-Type": "application/x-protobuf" },
        }),
      );
      const result = deliverOtlp(readOtlpDeliveryConfig(configEnv)!, "logs", freshLog(), send);
      await vi.advanceTimersByTimeAsync(5000);
      expect(await result).toEqual({ outcome: "ambiguous" });
      expect(cancel).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not consume another queue or retry an ambiguous success", async () => {
    const message = item();
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response("private", { status: 200 }));
    await expect(
      consumeOtlpBatch({ queue: "unrelated", messages: [message] }, configEnv, send),
    ).rejects.toThrow("Unsupported queue");
    expect(send).not.toHaveBeenCalled();
    await consumeOtlpBatch(queue(message), configEnv, send, vi.fn());
    expect(message.ack).toHaveBeenCalledOnce();
    expect(message.retry).not.toHaveBeenCalled();
  });
  it("rejects missing delivery bindings and disabled signals before outbound calls", async () => {
    expect(readOtlpDeliveryConfig(null)).toBeUndefined();
    expect(readOtlpDeliveryConfig("not a binding")).toBeUndefined();
    expect(readOtlpDeliveryConfig({ ...configEnv, OTLP_LOGS_ENABLED: "false" })).toBeUndefined();
    expect(createQueueOtlpAdmission(configEnv, "logs")).toBeUndefined();
    const producer = vi.fn().mockResolvedValue(undefined);
    const admission = createQueueOtlpAdmission(
      { ...configEnv, OTLP_QUEUE: { send: producer } },
      "logs",
    )!;
    const deadline = createDeadline(1000);
    try {
      expect(
        await admission("metrics", batch(gauge(new Uint8Array(), 0.25, Date.now())), deadline),
      ).toBe("unavailable");
      expect(producer).not.toHaveBeenCalled();
    } finally {
      deadline.dispose();
    }
    const config = readOtlpDeliveryConfig(configEnv)!;
    const send = vi.fn<typeof fetch>();
    expect(await deliverOtlp(config, "metrics", freshLog(), send)).toEqual({ outcome: "rejected" });
    expect(send).not.toHaveBeenCalled();
  });
  it("bounds provider responses, handles empty acknowledgments and isolates diagnostic failures", async () => {
    const config = readOtlpDeliveryConfig(configEnv)!;
    const send = vi.fn<typeof fetch>();
    send.mockResolvedValueOnce(
      new Response(null, { status: 200, headers: { "Content-Type": "application/x-protobuf" } }),
    );
    expect(await deliverOtlp(config, "logs", freshLog(), send)).toEqual({ outcome: "sent" });
    send.mockResolvedValueOnce(success(new Uint8Array(4097)));
    expect(await deliverOtlp(config, "logs", freshLog(), send)).toEqual({ outcome: "ambiguous" });
    const disabled = item();
    await consumeOtlpBatch(
      queue(disabled),
      { ...configEnv, OTLP_LOGS_ENABLED: "false", OTLP_METRICS_ENABLED: "true" },
      send,
      () => {
        throw new Error("synthetic sink");
      },
    );
    expect(disabled.retry).toHaveBeenCalledWith({ delaySeconds: 15 });
    const expired = item({ ...envelope(), acceptedAt: Date.now() + 3600000 });
    const bad = item({ malformed: true });
    await consumeOtlpBatch(
      { queue: DEV_OTLP_QUEUE_NAME, messages: [expired, bad] },
      configEnv,
      send,
      () => {
        throw new Error("synthetic sink");
      },
    );
    expect(expired.ack).toHaveBeenCalledOnce();
    expect(bad.ack).toHaveBeenCalledOnce();
    await expect(
      consumeOtlpBatch(
        { queue: DEV_OTLP_QUEUE_NAME, messages: [] },
        { ...configEnv, APP_ENV: "production" },
        send,
      ),
    ).rejects.toThrow("Unsupported queue");
    expect(send).toHaveBeenCalledTimes(2);
  });
});
