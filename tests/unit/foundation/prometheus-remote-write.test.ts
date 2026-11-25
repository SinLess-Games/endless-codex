import { describe, expect, it, vi } from "vitest";
import {
  encodePrometheusBatch,
  encodeSnappyBlock,
  writePrometheusBatch,
  type PrometheusSeries,
} from "@/worker/lib/observability/prometheus-remote-write";

const config = {
  url: "https://example.invalid/api/prom/push",
  username: "123",
  password: "test-token",
};
const series: PrometheusSeries[] = [
  { labels: { __name__: "endless_codex_requests" }, samples: [{ value: 1, timestamp: 1 }] },
];

describe("Prometheus Remote Write transport", () => {
  it("encodes the expected protobuf wire fields for a single sample", () => {
    const label = new TextEncoder().encode("endless_codex_requests");
    const name = new TextEncoder().encode("__name__");
    expect([...encodePrometheusBatch(series)]).toEqual([
      10,
      49,
      10,
      34,
      10,
      8,
      ...name,
      18,
      22,
      ...label,
      18,
      11,
      9,
      0,
      0,
      0,
      0,
      0,
      0,
      240,
      63,
      16,
      1,
    ]);
  });

  it("encodes raw Snappy literals at short and extended lengths", () => {
    expect([...encodeSnappyBlock(Uint8Array.of(1, 2, 3))]).toEqual([3, 8, 1, 2, 3]);
    expect([...encodeSnappyBlock(new Uint8Array(61)).slice(0, 3)]).toEqual([61, 240, 60]);
    expect([...encodeSnappyBlock(new Uint8Array(65537)).slice(0, 6)]).toEqual([
      129, 128, 4, 244, 255, 255,
    ]);
  });

  it("rejects duplicate series, unordered samples and unreviewed label keys", () => {
    expect(() => encodePrometheusBatch([...series, ...series])).toThrow();
    expect(() =>
      encodePrometheusBatch([
        {
          ...series[0],
          samples: [
            { value: 1, timestamp: 2 },
            { value: 2, timestamp: 1 },
          ],
        },
      ]),
    ).toThrow();
    expect(() =>
      encodePrometheusBatch([{ ...series[0], labels: { ...series[0].labels, user_id: "123" } }]),
    ).toThrow();
  });

  it("uses the specified wire headers and does not follow redirects", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    expect(await writePrometheusBatch(config, series, send)).toEqual({ outcome: "sent" });
    expect(send).toHaveBeenCalledWith(
      config.url,
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        headers: expect.objectContaining({
          Authorization: "Basic " + btoa("123:test-token"),
          "Content-Encoding": "snappy",
          "Content-Type": "application/x-protobuf",
          "X-Prometheus-Remote-Write-Version": "0.1.0",
        }),
        body: expect.any(ArrayBuffer),
      }),
    );
  });

  it.each([429, 500, 503])("classifies %i as retryable", async (status) => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }));
    expect(await writePrometheusBatch(config, series, send)).toEqual({
      outcome: "retryable",
      status,
    });
  });

  it("rejects 401 without exposing the response body", async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(new Response("secret", { status: 401 }));
    expect(await writePrometheusBatch(config, series, send)).toEqual({
      outcome: "rejected",
      status: 401,
    });
  });

  it("sanitizes network failures and never sends empty or insecure batches", async () => {
    const send = vi.fn<typeof fetch>().mockRejectedValue(new Error("test-token"));
    expect(await writePrometheusBatch(config, [], send)).toEqual({ outcome: "empty" });
    await expect(
      writePrometheusBatch(
        { ...config, url: "http://example.invalid/api/prom/push" },
        series,
        send,
      ),
    ).rejects.toThrow("Invalid Prometheus");
    expect(send).not.toHaveBeenCalled();
    expect(await writePrometheusBatch(config, series, send)).toEqual({ outcome: "retryable" });
  });
});
