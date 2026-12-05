// Local-only integration smoke test for the bundled Worker. No account access,
// deployment, persisted queues, real credentials, or outbound network delivery.
import assert from "node:assert/strict";
import { withinRateLimitWindow } from "../security/rate-limit-window.mjs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { setTimeout as sleep } from "node:timers/promises";

const require = createRequire(import.meta.url);
// Use Wrangler's installed emulator, not an unpinned additional dependency.
const wranglerRequire = createRequire(require.resolve("wrangler/package.json"));
const {
  Miniflare,
  convertV4MiniflareOptions,
  Response: MockResponse,
} = wranglerRequire("miniflare");

const root = new URL("../../", import.meta.url);
const manifest = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
const builtConfig = JSON.parse(
  await readFile(new URL("dist/endless_codex/wrangler.json", root), "utf8"),
);
const script = await readFile(new URL("dist/endless_codex/index.js", root), "utf8");
const template = JSON.parse(
  await readFile(new URL("config/observability/otlp-queues.example.json", root), "utf8"),
);
const queue = template.queues.producers[0].queue;
const dlq = template.queues.consumers[0].dead_letter_queue;
const token = "local-only-collector-token-0123456789";
const gateway = "https://otlp-gateway-local-test.grafana.net";
const auth = "Basic " + btoa("12345:local-only-fake-token");
const bindings = {
  APP_ENV: "test",
  LOG_LEVEL: "error",
  OTLP_INGEST_TOKEN: token,
  OTLP_QUEUE_ENABLED: "true",
  OTLP_METRICS_ENABLED: "true",
  OTLP_LOGS_ENABLED: "true",
  OTLP_TRACES_ENABLED: "true",
  GRAFANA_OTLP_ENDPOINT: gateway + "/otlp",
  GRAFANA_OTLP_INSTANCE_ID: "12345",
  GRAFANA_OTLP_TOKEN: "local-only-fake-token",
};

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
const time = (field, ms = Date.now()) => fixed(field, BigInt(ms) * 1_000_000n);
const attr = (key, value) => message(1, bytes(text(1, key), message(2, text(1, value))));
const resource = bytes(
  attr("service.name", "endless-codex"),
  attr("service.version", manifest.version),
  attr("deployment.environment.name", "test"),
);
const batch = (record) =>
  message(
    1,
    bytes(
      message(1, resource),
      message(2, bytes(message(1, text(1, "endless-codex")), message(2, record))),
    ),
  );
const metric = () =>
  batch(
    bytes(
      text(1, "endless_codex.http.request.duration"),
      text(3, "s"),
      message(5, message(1, bytes(time(3), fixed(4, 0.25)))),
    ),
  );
const log = (event = "http.request.completed") =>
  batch(bytes(time(1), integer(2, 9), message(5, text(1, event))));
const span = () => {
  const now = Date.now();
  return batch(
    bytes(
      message(1, Buffer.alloc(16, 1)),
      message(2, Buffer.alloc(8, 2)),
      text(5, "GET /api/v1/health"),
      integer(6, 2),
      time(7, now - 100),
      time(8, now),
    ),
  );
};

const calls = [];
const violations = [];
const expected = new Map();
const failures = new Map();
const origin = "https://endless-codex.test";
const outboundService = async (request) => {
  const url = new URL(request.url);
  const signal = url.pathname.split("/").at(-1);
  const payload = Buffer.from(await request.arrayBuffer());
  if (
    url.origin !== gateway ||
    url.pathname !== "/otlp/v1/" + signal ||
    request.method !== "POST" ||
    request.headers.get("Authorization") !== auth ||
    request.headers.get("Content-Type") !== "application/x-protobuf" ||
    !expected.get(signal)?.some((value) => value.equals(payload))
  ) {
    violations.push("unexpected outbound request");
    return new MockResponse(null, { status: 400 });
  }
  calls.push({ signal, payload, at: Date.now() });
  const response = failures.get(signal)?.shift();
  const status = response?.status ?? (signal === "logs" ? 204 : 200);
  return new MockResponse(response?.body ?? null, {
    status,
    headers: { "Content-Type": "application/x-protobuf", ...response?.headers },
  });
};
const options = {
  host: "127.0.0.1",
  port: 0,
  cf: false,
  workers: [
    {
      name: "endless-codex-local",
      modules: true,
      script,
      compatibilityDate: builtConfig.compatibility_date,
      compatibilityFlags: builtConfig.compatibility_flags,
      bindings,
      queueProducers: { OTLP_QUEUE: queue },
      queueConsumers: {
        [queue]: { maxBatchSize: 10, maxBatchTimeout: 1, maxRetries: 1, deadLetterQueue: dlq },
      },
      ratelimits: {
        ANONYMOUS_RATE_LIMITER: {
          namespace_id: "otlp-local-anon",
          simple: { limit: 10, period: 60 },
        },
        HEALTH_RATE_LIMITER: {
          namespace_id: "otlp-local-health",
          simple: { limit: 10, period: 60 },
        },
      },
      outboundService,
    },
    {
      name: "local-dlq-observer",
      modules: true,
      compatibilityDate: builtConfig.compatibility_date,
      script: `export default {
        async queue(batch, env) {
          for (const message of batch.messages) {
            await env.CAPTURE.put("dead-letter", JSON.stringify(message.body));
            message.ack();
          }
        }
      }`,
      kvNamespaces: { CAPTURE: "local-dlq-capture" },
      queueConsumers: { [dlq]: { maxBatchSize: 1, maxBatchTimeout: 1 } },
      outboundService: () => new MockResponse(null, { status: 403 }),
    },
  ],
};
const mf = new Miniflare(convertV4MiniflareOptions(options));
async function until(predicate, description, timeout = 8000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await predicate()) return;
    await sleep(100);
  }
  throw new Error("Timed out: " + description);
}
async function post(signal, payload, credential = token, extraHeaders = {}) {
  return mf.dispatchFetch(origin + "/api/v1/otlp/v1/" + signal, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + credential,
      "Content-Type": "application/x-protobuf",
      "CF-Connecting-IP": "192.0.2.1",
      ...extraHeaders,
    },
    body: payload,
  });
}
function expectPayload(signal, payload) {
  const previous = expected.get(signal) ?? [];
  previous.push(payload);
  expected.set(signal, previous);
  return payload;
}
try {
  await mf.ready;
  console.log("Local workerd and Queues ready.");
  const legacy = await mf.dispatchFetch(origin + "/api/", {
    headers: { "CF-Connecting-IP": "192.0.2.2" },
  });
  assert.equal(legacy.status, 200);
  assert.deepEqual(await legacy.json(), { name: "Cloudflare" });
  const health = await mf.dispatchFetch(origin + "/api/v1/health/detailed", {
    headers: { "CF-Connecting-IP": "192.0.2.2" },
  });
  assert.equal(health.status, 200);
  assert.equal((await health.json()).checks.queues.status, "unknown");
  assert.equal((await post("logs", log(), "incorrect-token")).status, 401);
  assert.equal((await post("logs", Buffer.from([10, 0]))).status, 400);
  assert.equal((await post("logs", log("private-message"))).status, 400);
  assert.equal((await post("logs", Buffer.alloc(60 * 1024 + 1))).status, 413);
  assert.equal((await post("logs", log(), token, { Origin: origin })).status, 401);
  assert.equal((await post("logs", log(), token, { "Content-Encoding": "gzip" })).status, 415);
  const burst = await withinRateLimitWindow(async (attempt) => {
    const headers = { "CF-Connecting-IP": "192.0.2." + (99 + attempt) };
    const rejected = [];
    for (let i = 0; i < 10; i++) {
      const response = await post("logs", log(), "wrong-token", headers);
      rejected.push(response.status);
      await response.arrayBuffer();
    }
    // Use valid authentication but malformed telemetry: even if the minute
    // changes during this probe, it cannot enter the real local queue.
    const denied = await post("logs", Buffer.from([10, 0]), token, headers);
    const result = {
      rejected,
      status: denied.status,
      retryAfter: denied.headers.get("retry-after"),
    };
    await denied.arrayBuffer();
    return result;
  });
  assert.deepEqual(burst.rejected, Array(10).fill(401));
  assert.equal(burst.status, 429);
  assert.equal(burst.retryAfter, "60");
  assert.equal(calls.length, 0);
  console.log("PASS: HTTP entry point, health, authentication, privacy, size limits.");

  for (const [signal, payload] of [
    ["metrics", metric()],
    ["logs", log()],
    ["traces", span()],
  ]) {
    const response = await post(signal, expectPayload(signal, payload));
    assert.equal(response.status, 200);
    assert.equal((await response.arrayBuffer()).byteLength, 0);
  }
  await until(() => calls.length === 3, "three queue deliveries");
  assert.deepEqual(calls.map((call) => call.signal).sort(), ["logs", "metrics", "traces"]);
  console.log("PASS: actual Queue send and automatic consumer delivery for all three signals.");

  // Native queue retry scheduling, then native dead-letter forwarding after one
  // retry. One retry is a deliberate shorter smoke-test setting, not production.
  failures.set("metrics", [{ status: 503 }, { status: 503 }]);
  const retryPayload = expectPayload("metrics", metric());
  assert.equal(
    (await post("metrics", retryPayload, token, { "CF-Connecting-IP": "192.0.2.3" })).status,
    200,
  );
  const matching = () => calls.filter((call) => call.payload.equals(retryPayload));
  await until(() => matching().length === 1, "first retryable response");
  await until(() => matching().length === 2, "native delayed retry", 25000);
  assert.ok(matching()[1].at - matching()[0].at >= 14000);
  const capture = await mf.getKVNamespace("CAPTURE", "local-dlq-observer");
  await until(async () => !!(await capture.get("dead-letter")), "native dead-letter forwarding");
  const dead = JSON.parse(await capture.get("dead-letter"));
  assert.equal(dead.signal, "metrics");
  assert.equal(dead.payload, retryPayload.toString("base64"));
  console.log("PASS: native delayed retry and dead-letter delivery after exhaustion.");

  failures.set("logs", [{ status: 200, body: Buffer.from([10, 2, 8, 1]) }]);
  const partial = expectPayload("logs", log());
  assert.equal(
    (await post("logs", partial, token, { "CF-Connecting-IP": "192.0.2.3" })).status,
    200,
  );
  await until(() => calls.some((call) => call.payload.equals(partial)), "partial-success response");
  const count = calls.length;
  // Directly inject malformed envelope into the actual queue; it must not export.
  const producer = await mf.getQueueProducer("OTLP_QUEUE", "endless-codex-local");
  await producer.send(
    { version: 1, signal: "logs", acceptedAt: Date.now(), payload: "AB==" },
    { contentType: "json" },
  );
  await sleep(16000);
  assert.equal(calls.length, count);
  assert.deepEqual(violations, []);
  console.log(
    "PASS: partial success acknowledged without retry; invalid queued envelope not exported.",
  );
  console.log("All local Worker/Queue smoke checks passed; no real Grafana requests.");
} finally {
  await mf.dispose();
}
