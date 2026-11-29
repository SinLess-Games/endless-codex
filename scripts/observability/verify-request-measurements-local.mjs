// Isolated workerd test and optional local k6 comparison. No external requests.
import assert from "node:assert/strict";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
const require = createRequire(import.meta.url);
const {
  Miniflare,
  convertV4MiniflareOptions,
  Response: MockResponse,
} = createRequire(require.resolve("wrangler/package.json"))("miniflare");
const root = new URL("../../", import.meta.url);
const config = JSON.parse(
  await readFile(new URL("dist/endless_codex/wrangler.json", root), "utf8"),
);
const script = await readFile(new URL("dist/endless_codex/index.js", root), "utf8");
const queue = "endless-codex-otlp";
const gateway = "https://otlp-gateway-local-test.grafana.net";
const k6 = process.env.K6_BIN;
const calls = [];
async function start(enabled) {
  return new Miniflare(
    convertV4MiniflareOptions({
      host: "127.0.0.1",
      port: 0,
      cf: false,
      workers: [
        {
          name: "request-measurement-test",
          modules: true,
          script,
          compatibilityDate: config.compatibility_date,
          compatibilityFlags: config.compatibility_flags,
          bindings: {
            APP_ENV: "test",
            LOG_LEVEL: "error",
            OTLP_REQUEST_MEASUREMENTS_ENABLED: enabled ? "true" : "false",
            OTLP_QUEUE_ENABLED: "true",
            OTLP_LOGS_ENABLED: "true",
            OTLP_METRICS_ENABLED: "true",
            GRAFANA_OTLP_ENDPOINT: gateway + "/otlp",
            GRAFANA_OTLP_INSTANCE_ID: "123",
            GRAFANA_OTLP_TOKEN: "local-only-fake-token",
          },
          queueProducers: { OTLP_QUEUE: queue },
          queueConsumers: { [queue]: { maxBatchSize: 10, maxBatchTimeout: 1, maxRetries: 0 } },
          outboundService: async (request) => {
            const url = new URL(request.url);
            const signal = url.pathname.split("/").at(-1);
            const payload = Buffer.from(await request.arrayBuffer());
            if (
              url.origin !== gateway ||
              !["logs", "metrics"].includes(signal) ||
              url.pathname !== "/otlp/v1/" + signal ||
              request.method !== "POST" ||
              request.headers.get("Content-Type") !== "application/x-protobuf"
            ) {
              calls.push({ signal: "invalid" });
              return new MockResponse(null, { status: 400 });
            }
            calls.push({ signal, payload });
            return new MockResponse(null, {
              status: signal === "logs" ? 204 : 200,
              headers: { "Content-Type": "application/x-protobuf" },
            });
          },
        },
      ],
    }),
  );
}
const until = async (predicate) => {
  for (let i = 0; i < 100; i++) {
    if (predicate()) return;
    await sleep(100);
  }
  throw new Error("Timed out waiting for local queue delivery");
};
const baselines = [];
async function benchmark(mf, enabled) {
  if (!k6) return;
  const target = (await mf.ready).origin;
  const directory = await mkdtemp(join(tmpdir(), "ec-k6-"));
  const configPath = join(directory, "config.json");
  const summaryPath = join(directory, "summary.json");
  try {
    await writeFile(configPath, "{}");
    console.log("k6 exporter " + (enabled ? "enabled" : "disabled"));
    await new Promise((resolve, reject) => {
      const child = spawn(
        k6,
        [
          "run",
          "--quiet",
          "--no-usage-report",
          "--config",
          configPath,
          "--summary-export",
          summaryPath,
          "tests/performance/api-baseline.js",
        ],
        {
          cwd: root,
          // Never inherit output/cloud credentials, proxies, or external k6 configuration.
          env: { PATH: process.env.PATH, HOME: directory, BASE_URL: target },
          stdio: "inherit",
        },
      );
      child.on("error", reject);
      child.on("exit", (code) =>
        code === 0 ? resolve() : reject(new Error("k6 threshold failed")),
      );
    });
    const summary = JSON.parse(await readFile(summaryPath, "utf8"));
    const duration = summary.metrics?.http_req_duration;
    const p95 = duration?.values?.["p(95)"] ?? duration?.["p(95)"];
    assert.ok(Number.isFinite(p95), "k6 summary missing p95");
    baselines.push(p95);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
for (const enabled of [false, true]) {
  calls.length = 0;
  const mf = await start(enabled);
  try {
    await mf.ready;
    const res = await mf.dispatchFetch(
      "https://endless-codex.test/api/v1/health/detailed?private=fixture",
    );
    assert.equal(res.status, 200);
    assert.ok(res.headers.get("x-request-id"));
    if (enabled) {
      await until(() => calls.length >= 2);
      assert.deepEqual(calls.map((c) => c.signal).sort(), ["logs", "metrics"]);
      for (const { payload } of calls) {
        const text = payload.toString();
        assert.ok(text.includes("/api/v1/health/detailed"));
        assert.ok(!text.includes("private=fixture"));
        assert.ok(!text.includes(res.headers.get("x-request-id")));
      }
    } else {
      await sleep(1500);
      assert.equal(calls.length, 0);
    }
    await benchmark(mf, enabled);
    if (enabled && k6) await until(() => calls.length > 2);
    assert.ok(calls.every((c) => c.signal !== "invalid"));
    console.log("PASS: request export " + (enabled ? "enabled" : "disabled"));
  } finally {
    await mf.dispose();
  }
}

if (k6) {
  assert.equal(baselines.length, 2);
  const overhead = baselines[1] - baselines[0];
  // A deliberately generous local regression guard, not a hosted latency SLO.
  assert.ok(overhead <= 25, "Optional exporter added more than 25 ms to local p95");
  console.log("PASS: local p95 overhead " + overhead.toFixed(2) + " ms (budget 25 ms)");
}
