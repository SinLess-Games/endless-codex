import { VERSION } from "@grafana/faro-web-sdk";
import { describe, expect, it, vi } from "vitest";
import { createFaroTransport } from "@/lib/observability/faro-transport";
import { resolveFaroPolicy } from "@/lib/observability/faro-policy";

const policy = resolveFaroPolicy({
  enabled: "true",
  consent: true,
  environment: "development",
  platform: "web",
  url: "https://faro-collector-example.grafana.net/collect/test-app",
})!;
const measurement = {
  type: "measurement",
  payload: { type: "web-vitals", values: { lcp: 125, secret: 42 }, context: { url: "private" } },
  meta: { session: { id: "private" }, user: { email: "private" } },
};

describe("consent-gated Faro transport", () => {
  it("rebuilds the final wire payload and omits cookies, referrers, and redirects", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 202 }));
    const transport = createFaroTransport(policy, fetcher);
    await transport.transmit(measurement);
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, options] = fetcher.mock.calls[0];
    expect(url).toBe(policy.url);
    expect(options).toMatchObject({
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      keepalive: false,
    });
    expect(new Headers(options?.headers).get("X-Faro-Session-Id")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    const body = JSON.parse(String(options?.body));
    expect(body).toEqual({
      meta: { app: policy.app, sdk: { name: "faro", version: VERSION } },
      measurements: [{ type: "web-vitals", values: { lcp: 125 }, timestamp: expect.any(String) }],
    });
  });

  it("uses a fresh identifier for each consent interval, ignoring incoming identity", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null));
    const first = createFaroTransport(policy, fetcher);
    await first.transmit(measurement);
    await first.transmit(measurement);
    first.stop();
    await first.transmit(measurement);
    const second = createFaroTransport(policy, fetcher);
    await second.transmit(measurement);
    const ids = fetcher.mock.calls.map(([, options]) =>
      new Headers(options?.headers).get("X-Faro-Session-Id"),
    );
    expect(ids).toHaveLength(3);
    expect(ids[0]).toBe(ids[1]);
    expect(ids[0]).not.toBe(ids[2]);
    expect(ids).not.toContain("private");
    second.stop();
  });

  it("drops non-vital signals and blocks sends after withdrawal", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null));
    const transport = createFaroTransport(policy, fetcher);
    for (const type of ["log", "trace", "exception", "event"]) {
      await transport.transmit({ ...measurement, type });
    }
    transport.stop();
    await transport.transmit(measurement);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("aborts in-flight requests on withdrawal, with no retries", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(
        (_url, options) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener("abort", () => reject(new Error("aborted"))),
          ),
      );
    const transport = createFaroTransport(policy, fetcher);
    const pending = transport.transmit(measurement);
    transport.stop();
    await pending;
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    await transport.transmit(measurement);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("limits total requests and never retries failed exports", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("network"));
    const transport = createFaroTransport(policy, fetcher);
    for (let i = 0; i < 15; i++) await transport.transmit(measurement);
    expect(fetcher).toHaveBeenCalledTimes(10);
  });

  it("times out a stalled request without retrying", async () => {
    vi.useFakeTimers();
    try {
      const fetcher = vi
        .fn<typeof fetch>()
        .mockImplementation(
          (_url, options) =>
            new Promise((_resolve, reject) =>
              options?.signal?.addEventListener("abort", () => reject(new Error("timeout"))),
            ),
        );
      const transport = createFaroTransport(policy, fetcher);
      const pending = transport.transmit(measurement);
      await vi.advanceTimersByTimeAsync(5000);
      await pending;
      expect(fetcher).toHaveBeenCalledOnce();
      expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
