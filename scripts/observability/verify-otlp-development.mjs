// Explicit operator-only development smoke producer. Sends synthetic records
// only to the local Worker. The Worker's configured exporter owns external IO.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";

const base = "http://127.0.0.1:18789";
if (process.env.APP_ENV !== "development") throw new Error("Development environment required");
const token = process.env.OTLP_INGEST_TOKEN;
if (!token || !/^[A-Za-z0-9_-]{32,256}$/.test(token))
  throw new Error("Development collector credential missing");
const manifest = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
const timestamp = Date.now();
const traceId = randomBytes(16);
const spanId = randomBytes(8);
function varint(number) {
  const output = [];
  do {
    const low = number % 128;
    number = Math.floor(number / 128);
    output.push(low + (number ? 128 : 0));
  } while (number);
  return Buffer.from(output);
}
const bytes = (...parts) => Buffer.concat(parts.map((part) => Buffer.from(part)));
const message = (field, value) => bytes(varint(field * 8 + 2), varint(value.length), value);
const text = (field, value) => message(field, Buffer.from(value));
const integer = (field, value) => bytes(varint(field * 8), varint(value));
const fixed = (field, value) => {
  const raw = Buffer.alloc(8);
  if (typeof value === "bigint") raw.writeBigUInt64LE(value);
  else raw.writeDoubleLE(value);
  return bytes(varint(field * 8 + 1), raw);
};
const time = (field, ms = timestamp) => fixed(field, BigInt(ms) * 1_000_000n);
const kv = (key, value) => bytes(text(1, key), message(2, text(1, value)));
const resource = bytes(
  message(1, kv("service.name", "endless-codex")),
  message(1, kv("service.version", manifest.version)),
  message(1, kv("deployment.environment.name", "development")),
);
const batch = (record) =>
  message(
    1,
    bytes(
      message(1, resource),
      message(2, bytes(message(1, text(1, "endless-codex")), message(2, record))),
    ),
  );
const metric = batch(
  bytes(
    text(1, "endless_codex.http.request.duration"),
    text(3, "s"),
    message(
      5,
      message(1, bytes(time(3), fixed(4, 0.25), message(7, kv("http.route", "/api/v1/health")))),
    ),
  ),
);
const log = batch(
  bytes(
    time(1),
    integer(2, 9),
    message(5, text(1, "http.request.completed")),
    message(9, traceId),
    message(10, spanId),
  ),
);
const span = batch(
  bytes(
    message(1, traceId),
    message(2, spanId),
    text(5, "GET /api/v1/health"),
    integer(6, 2),
    time(7, timestamp - 100),
    time(8),
  ),
);
for (const [signal, payload] of [
  ["metrics", metric],
  ["logs", log],
  ["traces", span],
]) {
  const response = await fetch(base + "/api/v1/otlp/v1/" + signal, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/x-protobuf",
      "CF-Connecting-IP": "192.0.2.10",
    },
    body: payload,
    signal: AbortSignal.timeout(8000),
  });
  console.log(signal + " local admission HTTP " + response.status);
  assert.equal(response.status, 200);
  assert.equal((await response.arrayBuffer()).byteLength, 0);
}
console.log(
  JSON.stringify({
    timestamp: new Date(timestamp).toISOString(),
    traceId: traceId.toString("hex"),
    spanId: spanId.toString("hex"),
    metric: 0.25,
    route: "/api/v1/health",
  }),
);
console.log("Local admission verified. Query Grafana separately to prove delivery.");
