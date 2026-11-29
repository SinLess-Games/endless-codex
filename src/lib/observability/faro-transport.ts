import { VERSION } from "@grafana/faro-web-sdk";
import { sanitizeFaroMeasurement, type FaroPolicy } from "@/lib/observability/faro-policy";

const MAX_REQUESTS = 10;
const MAX_PENDING = 2;
const TIMEOUT_MS = 5000;

/** One page's consent interval, with no buffering, retries, or unload beacons. */
export function createFaroTransport(policy: FaroPolicy, send: typeof fetch = fetch) {
  // Created only by the consent-gated SDK starter. Never persisted or tied to an account.
  let sessionId: string | undefined = crypto.randomUUID();
  let active = true;
  let requests = 0;
  const pending = new Set<AbortController>();

  async function transmit(item: unknown): Promise<void> {
    if (!active || !sessionId || requests >= MAX_REQUESTS || pending.size >= MAX_PENDING) return;
    const safe = sanitizeFaroMeasurement(item, policy, active);
    if (!safe) return;
    const controller = new AbortController();
    pending.add(controller);
    requests++;
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await send(policy.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Faro-Session-Id": sessionId },
        body: JSON.stringify({
          meta: { ...safe.meta, sdk: { name: "faro", version: VERSION } },
          measurements: [safe.payload],
        }),
        credentials: "omit",
        referrerPolicy: "no-referrer",
        redirect: "error",
        cache: "no-store",
        keepalive: false,
        signal: controller.signal,
      });
      void response.body?.cancel().catch(() => undefined);
    } catch {
      // Optional telemetry must not interfere with gameplay or retry after withdrawal.
    } finally {
      clearTimeout(timer);
      pending.delete(controller);
    }
  }

  return {
    transmit,
    isActive: () => active,
    stop() {
      active = false;
      sessionId = undefined;
      for (const controller of pending) controller.abort();
      pending.clear();
    },
  };
}
