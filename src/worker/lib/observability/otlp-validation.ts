import {
  BILLING_REVIEW_QUEUED_EVENT,
  MAX_OTLP_BODY_BYTES,
  otlpAttributesSchema,
  otlpEventSchema,
  otlpResourceSchema,
  otlpSignalSchema,
  otlpSpanNameSchema,
  type OtlpSignal,
} from "@/shared/schemas/otlp";
import { APPLICATION_VERSION, SERVICE_NAME } from "@/shared/constants/application";
import type { AppEnvironment } from "@/worker/config/environment";
import type { RequestDeadline } from "@/worker/lib/request/deadline";
import type { OtlpAdmission } from "@/worker/routes/otlp";

// Strict, intentionally small OTLP/HTTP protobuf profile. Reject unknown fields,
// duplicate singular fields, unsupported wire types and unreviewed attributes.
// Field numbers follow opentelemetry-proto v1.5.0. This is not a general decoder.
type Wire = 0 | 1 | 2 | 5;
type Value = number | Uint8Array;
type FieldSpec = readonly [Wire, boolean?];
type Fields = Map<number, Value[]>;
const MAX_FIELDS = 4096;
const MAX_REPEATED = 64;
const MAX_RECORDS = 128;
const MAX_AGE_NS = 86_400_000_000_000n;
const MAX_FUTURE_NS = 300_000_000_000n;
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

class InvalidOtlp extends Error {}
function invalid(): never {
  throw new InvalidOtlp("Invalid or unsupported OTLP payload");
}

class Validator {
  private fieldCount = 0;
  private recordCount = 0;
  private readonly now: bigint;

  constructor(
    nowMs: number,
    private readonly deadline?: RequestDeadline,
    private readonly expectedEnvironment?: AppEnvironment,
    private readonly allowInternalBillingReview = false,
  ) {
    if (!Number.isSafeInteger(nowMs) || nowMs < 0) invalid();
    this.now = BigInt(nowMs) * 1_000_000n;
  }

  fields(data: Uint8Array, schema: Readonly<Record<number, FieldSpec>>): Fields {
    this.deadline?.throwIfAborted();
    let offset = 0;
    const result: Fields = new Map();
    const varint = () => {
      let value = 0;
      for (let i = 0; i < 5; i++) {
        if (offset >= data.length) invalid();
        const byte = data[offset++];
        if (i === 4 && byte > 15) invalid();
        value += (byte & 127) * 2 ** (7 * i);
        if (byte < 128) {
          if (i > 0 && byte === 0) invalid();
          return value;
        }
      }
      return invalid();
    };
    const bytes = (size: number) => {
      if (size > data.length - offset) invalid();
      const value = data.subarray(offset, offset + size);
      offset += size;
      return value;
    };
    while (offset < data.length) {
      if (++this.fieldCount > MAX_FIELDS) invalid();
      const tag = varint();
      const number = Math.floor(tag / 8);
      const wire = tag % 8;
      const spec = schema[number];
      if (!spec || wire !== spec[0]) invalid();
      const values = result.get(number) ?? [];
      if (values.length >= (spec[1] ? MAX_REPEATED : 1)) invalid();
      values.push(wire === 0 ? varint() : bytes(wire === 1 ? 8 : wire === 5 ? 4 : varint()));
      result.set(number, values);
    }
    return result;
  }

  record() {
    if (++this.recordCount > MAX_RECORDS) invalid();
  }

  timestamp(value: Uint8Array): bigint {
    const time = view(value).getBigUint64(0, true);
    if (time === 0n || time < this.now - MAX_AGE_NS || time > this.now + MAX_FUTURE_NS) invalid();
    return time;
  }

  attributes(fields: Fields, number: number, resource = false) {
    const schema = resource ? otlpResourceSchema : otlpAttributesSchema;
    const entries = new Map<string, string | number>();
    for (const bytes of many(fields, number, false)) {
      const kv = this.fields(bytes, { 1: [2], 2: [2] });
      const key = string(required(kv, 1));
      if (!Object.prototype.hasOwnProperty.call(schema.shape, key) || entries.has(key)) invalid();
      const any = this.fields(required(kv, 2), { 1: [2], 3: [0] });
      if (any.size !== 1) invalid();
      entries.set(key, any.has(1) ? string(required(any, 1)) : scalar(any, 3));
    }
    if (!schema.safeParse(Object.fromEntries(entries)).success) invalid();
    if (
      resource &&
      this.expectedEnvironment !== undefined &&
      entries.get("deployment.environment.name") !== this.expectedEnvironment
    )
      invalid();
  }

  scope(data: Uint8Array) {
    const fields = this.fields(data, { 1: [2], 2: [2] });
    if (string(required(fields, 1)) !== SERVICE_NAME) invalid();
    if (fields.has(2) && string(required(fields, 2)) !== APPLICATION_VERSION) invalid();
  }

  envelope(signal: OtlpSignal, data: Uint8Array) {
    const root = this.fields(data, { 1: [2, true] });
    for (const entry of many(root, 1)) {
      const resource = this.fields(entry, { 1: [2], 2: [2, true] });
      this.attributes(this.fields(required(resource, 1), { 1: [2, true] }), 1, true);
      for (const group of many(resource, 2)) {
        const scope = this.fields(group, { 1: [2], 2: [2, true] });
        this.scope(required(scope, 1));
        for (const item of many(scope, 2)) {
          if (signal === "metrics") this.metric(item);
          else if (signal === "logs") this.log(item);
          else this.span(item);
        }
      }
    }
  }

  metric(data: Uint8Array) {
    const fields = this.fields(data, { 1: [2], 3: [2], 5: [2], 7: [2] });
    const name = string(required(fields, 1));
    const unit = string(required(fields, 3));
    const counter = name === "endless_codex.http.requests" && unit === "1";
    const duration = name === "endless_codex.http.request.duration" && unit === "s";
    if ((!counter && !duration) || fields.has(5) === fields.has(7)) invalid();
    if (counter !== fields.has(7)) invalid();
    const points = this.fields(
      required(fields, counter ? 7 : 5),
      counter ? { 1: [2, true], 2: [0], 3: [0] } : { 1: [2, true] },
    );
    // Delta monotonic sums only, so a bounded timestamp window is meaningful.
    if (counter && (scalar(points, 2) !== 1 || scalar(points, 3) !== 1)) invalid();
    for (const point of many(points, 1)) {
      this.record();
      const p = this.fields(point, { 2: [1], 3: [1], 4: [1], 6: [1], 7: [2, true] });
      this.attributes(p, 7);
      const time = this.timestamp(required(p, 3));
      if (counter && !p.has(2)) invalid();
      if (p.has(2) && this.timestamp(required(p, 2)) > time) invalid();
      if (p.has(4) === p.has(6)) invalid();
      const value = p.has(4)
        ? view(required(p, 4)).getFloat64(0, true)
        : Number(view(required(p, 6)).getBigInt64(0, true));
      if (
        !Number.isFinite(value) ||
        value < 0 ||
        (counter ? !Number.isSafeInteger(value) || value > 1_000_000_000 : value > 86_400)
      )
        invalid();
    }
  }

  log(data: Uint8Array) {
    this.record();
    const fields = this.fields(data, {
      1: [1],
      2: [0],
      3: [2],
      5: [2],
      6: [2, true],
      8: [5],
      9: [2],
      10: [2],
      11: [1],
      12: [2],
    });
    this.timestamp(required(fields, 1));
    if (fields.has(11)) this.timestamp(required(fields, 11));
    const severity = scalar(fields, 2);
    if (severity < 1 || severity > 24) invalid();
    if (
      fields.has(3) &&
      !["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "FATAL"].includes(string(required(fields, 3)))
    )
      invalid();
    if (!fields.has(5) && !fields.has(12)) invalid();
    const event = fields.has(12) ? string(required(fields, 12)) : undefined;
    const body = fields.has(5)
      ? string(required(this.fields(required(fields, 5), { 1: [2] }), 1))
      : undefined;
    if ((event ?? body) === BILLING_REVIEW_QUEUED_EVENT) {
      if (
        !this.allowInternalBillingReview ||
        (this.expectedEnvironment !== "development" && this.expectedEnvironment !== "test") ||
        body !== BILLING_REVIEW_QUEUED_EVENT ||
        severity !== 13 ||
        [...fields.keys()].some((key) => key !== 1 && key !== 2 && key !== 5)
      )
        invalid();
      return;
    }
    if (
      !otlpEventSchema.safeParse(event ?? body).success ||
      (event !== undefined && body !== undefined && event !== body)
    )
      invalid();
    this.attributes(fields, 6);
    if (fields.has(9) !== fields.has(10)) invalid();
    if (fields.has(9)) {
      id(required(fields, 9), 16);
      id(required(fields, 10), 8);
    }
    if (fields.has(8) && view(required(fields, 8)).getUint32(0, true) > 1) invalid();
  }

  span(data: Uint8Array) {
    this.record();
    const fields = this.fields(data, {
      1: [2],
      2: [2],
      4: [2],
      5: [2],
      6: [0],
      7: [1],
      8: [1],
      9: [2, true],
      15: [2],
      16: [5],
    });
    id(required(fields, 1), 16);
    id(required(fields, 2), 8);
    if (fields.has(4)) id(required(fields, 4), 8);
    if (!otlpSpanNameSchema.safeParse(string(required(fields, 5))).success) invalid();
    if (fields.has(6) && scalar(fields, 6) > 5) invalid();
    const start = this.timestamp(required(fields, 7));
    if (this.timestamp(required(fields, 8)) < start) invalid();
    this.attributes(fields, 9);
    if (fields.has(15)) {
      const status = this.fields(required(fields, 15), { 3: [0] });
      if (status.has(3) && scalar(status, 3) > 2) invalid();
    }
    if (fields.has(16)) {
      const flags = view(required(fields, 16)).getUint32(0, true);
      // Only sampled and the two defined remote-parent bits are supported.
      if ((flags & ~0x301) !== 0 || ((flags & 0x200) !== 0 && (flags & 0x100) === 0)) invalid();
    }
  }
}

function view(bytes: Uint8Array) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
function required(fields: Fields, number: number): Uint8Array {
  const value = fields.get(number)?.[0];
  if (!(value instanceof Uint8Array)) invalid();
  return value;
}
function scalar(fields: Fields, number: number): number {
  const value = fields.get(number)?.[0];
  if (typeof value !== "number") invalid();
  return value;
}
function many(fields: Fields, number: number, required = true): Uint8Array[] {
  const values = fields.get(number) ?? [];
  if (required && values.length === 0) invalid();
  return values.map((value) => {
    if (!(value instanceof Uint8Array)) invalid();
    return value;
  });
}
function string(bytes: Uint8Array): string {
  if (bytes.length === 0 || bytes.length > 128) invalid();
  try {
    return decoder.decode(bytes);
  } catch {
    return invalid();
  }
}
function id(bytes: Uint8Array, length: number) {
  if (bytes.length !== length || !bytes.some((byte) => byte !== 0)) invalid();
}

/** Validate the entire batch. Never accept a partially inspected payload. */
export function validateOtlpPayload(
  signal: OtlpSignal,
  payload: Uint8Array,
  nowMs = Date.now(),
  deadline?: RequestDeadline,
  expectedEnvironment?: AppEnvironment,
  allowInternalBillingReview = false,
): boolean {
  try {
    if (
      !otlpSignalSchema.safeParse(signal).success ||
      !payload.length ||
      payload.length > MAX_OTLP_BODY_BYTES
    )
      return false;
    new Validator(nowMs, deadline, expectedEnvironment, allowInternalBillingReview).envelope(
      signal,
      payload,
    );
    deadline?.throwIfAborted();
    return true;
  } catch (error) {
    if (error instanceof InvalidOtlp) return false;
    throw error;
  }
}

/** Durable acceptance is injected; production remains disabled until configured. */
export function createValidatedOtlpAdmission(
  enqueue: (signal: OtlpSignal, payload: Uint8Array, deadline: RequestDeadline) => Promise<void>,
  expectedEnvironment?: AppEnvironment,
  allowInternalBillingReview = false,
): OtlpAdmission {
  return async (signal, payload, deadline) => {
    deadline.throwIfAborted();
    if (!payload.length || payload.length > MAX_OTLP_BODY_BYTES) return "invalid";
    const snapshot = payload.slice();
    if (
      !validateOtlpPayload(
        signal,
        snapshot,
        Date.now(),
        deadline,
        expectedEnvironment,
        allowInternalBillingReview,
      )
    )
      return "invalid";
    deadline.throwIfAborted();
    try {
      await enqueue(signal, snapshot, deadline);
    } catch {
      deadline.throwIfAborted();
      return "unavailable";
    }
    deadline.throwIfAborted();
    return "accepted";
  };
}
