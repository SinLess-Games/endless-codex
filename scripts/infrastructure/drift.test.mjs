import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDrift, metricPayload, publishMetrics } from "./drift.mjs";

test("checks all four roots with locked refresh-only plans and suppresses sensitive output", () => {
  const calls = [];
  const results = checkDrift((command, args, options) => {
    if (args.includes("state")) return { status: 0, stdout: "synthetic.resource\n" };
    calls.push({ command, args, options });
    return { status: [0, 2, 1, null][calls.length - 1] };
  });
  assert.deepEqual(results, [
    { environment: "dev", provider: "cloudflare", status: "clean" },
    { environment: "dev", provider: "grafana", status: "drift" },
    { environment: "prod", provider: "cloudflare", status: "unverified" },
    { environment: "prod", provider: "grafana", status: "unverified" },
  ]);
  for (const { args, options } of calls) {
    assert.ok(args.includes("plan"));
    assert.ok(args.includes("-refresh-only"));
    assert.ok(args.includes("-detailed-exitcode"));
    assert.ok(args.includes("-lock-timeout=30s"));
    assert.ok(!args.includes("apply"));
    assert.ok(!args.some((arg) => arg.startsWith("-out") || arg === "-lock=false"));
    assert.deepEqual(options.stdio, ["ignore", "ignore", "ignore"]);
  }
});

test("a failed or terminated process never reports clean", () => {
  for (const outcome of [{ status: 0, error: new Error("failure") }, { signal: "SIGTERM" }]) {
    assert.ok(checkDrift(() => outcome).every(({ status }) => status === "unverified"));
  }
});

test("missing or empty state never reports clean and never runs a plan", () => {
  for (const state of [{ status: 1 }, { status: 0, stdout: "" }, { status: 0, stdout: "  " }]) {
    const checks = checkDrift((command, args) => {
      assert.deepEqual(args.slice(-2), ["state", "list"]);
      return state;
    });
    assert.ok(checks.every(({ status }) => status === "unverified"));
  }
});

test("metric publication uses fixed labels and status codes, including missing targets", async () => {
  const date = new Date("2026-01-01T00:00:00Z");
  const checks = [
    { environment: "dev", provider: "cloudflare", status: "clean" },
    { environment: "dev", provider: "grafana", status: "drift" },
    { environment: "prod", provider: "cloudflare", status: "opaque-secret" },
  ];
  const payload = metricPayload(checks, date);
  assert.deepEqual(
    payload.resourceMetrics[0].scopeMetrics[0].metrics[0].gauge.dataPoints.map(
      (point) => point.asInt,
    ),
    ["0", "1", "2", "2"],
  );
  assert.ok(!JSON.stringify(payload).includes("opaque-secret"));
  const config = {
    endpoint: "https://otlp-gateway-test.grafana.net/otlp/v1/metrics",
    instanceId: "123",
    token: "synthetic",
  };
  await publishMetrics(config, checks, date, async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.deepEqual(JSON.parse(options.body), payload);
    return { ok: true, status: 200, json: async () => ({}) };
  });
  await assert.rejects(
    publishMetrics(
      { ...config, endpoint: "https://example.com/otlp/v1/metrics" },
      checks,
      date,
      () => assert.fail(),
    ),
    /Invalid Grafana/,
  );
  await assert.rejects(
    publishMetrics(config, checks, date, async () => ({
      ok: true,
      status: 200,
      json: async () => ({ partialSuccess: { rejectedDataPoints: "1" } }),
    })),
    /could not be verified/,
  );
  await assert.rejects(
    publishMetrics(config, checks, date, async () => {
      throw new Error(config.token);
    }),
    (error) => !String(error).includes(config.token),
  );
});
