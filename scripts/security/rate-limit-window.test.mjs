import assert from "node:assert/strict";
import { test } from "node:test";
import { withinRateLimitWindow } from "./rate-limit-window.mjs";

test("returns the first complete window result without retrying a denial failure", async () => {
  const attempts = [];
  const result = await withinRateLimitWindow(
    async (attempt) => {
      attempts.push(attempt);
      return 200;
    },
    () => 1000,
  );
  assert.equal(result, 200);
  assert.deepEqual(attempts, [0]);
});

test("retries a crossed minute with a fresh attempt, and fails closed after three crossings", async () => {
  let time = 59000;
  const attempts = [];
  assert.equal(
    await withinRateLimitWindow(
      async (attempt) => {
        attempts.push(attempt);
        time += 2000;
        return attempt;
      },
      () => time,
    ),
    1,
  );
  assert.deepEqual(attempts, [0, 1]);
  await assert.rejects(
    withinRateLimitWindow(
      async () => {
        time += 60000;
      },
      () => time,
    ),
    /single window/,
  );
});

test("does not hide a runtime exception", async () => {
  await assert.rejects(
    withinRateLimitWindow(async () => {
      throw new Error("fixture failure");
    }),
    /fixture failure/,
  );
});
