import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDrift } from "./drift.mjs";

test("checks all four roots with locked refresh-only plans and suppresses sensitive output", () => {
  const calls = [];
  const results = checkDrift((command, args, options) => {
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
