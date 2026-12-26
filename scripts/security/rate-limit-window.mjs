// The pinned Miniflare emulator uses fixed wall-clock epochs. A smoke-test
// burst crossing an epoch cannot establish the quota for a single window.
// Retry only that inconclusive case, using a fresh synthetic identity.
export async function withinRateLimitWindow(burst, now = Date.now) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const epoch = Math.floor(now() / 60000);
    const result = await burst(attempt);
    if (Math.floor(now() / 60000) === epoch) return result;
  }
  throw new Error("Local rate-limit smoke could not complete within a single window");
}
