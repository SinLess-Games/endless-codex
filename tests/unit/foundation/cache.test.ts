import { describe, expect, it, vi } from "vitest";
import { createRequestMemo, memoToken } from "@/worker/lib/cache/request-memo";
import {
  getPublicVersion,
  invalidatePublicVersion,
  isPublicVersionEligible,
  publicVersionKey,
  PUBLIC_VERSION_TTL_SECONDS,
  type DataCache,
} from "@/worker/lib/cache/public-version";
import { createDeadline } from "@/worker/lib/request/deadline";
import { createVersionResponse } from "@/worker/routes/version";
import { createApp } from "@/worker/app";

describe("request-local memo", () => {
  it("deduplicates pending work, isolates requests and retries rejected loads", async () => {
    const key = memoToken<number>();
    const first = createRequestMemo(),
      second = createRequestMemo();
    const load = vi.fn(async () => 42);
    const a = first.get(key, load),
      b = first.get(key, load);
    expect(a).toBe(b);
    expect(await Promise.all([a, b, second.get(key, load)])).toEqual([42, 42, 42]);
    expect(load).toHaveBeenCalledTimes(2);
    first.invalidate(key);
    await expect(
      first.get(key, async () => {
        throw Error("private");
      }),
    ).rejects.toThrow();
    expect(await first.get(key, () => 7)).toBe(7);
  });
  it("bounds entries and does not let a stale rejection evict a replacement", async () => {
    expect(() => createRequestMemo(0)).toThrow();
    const memo = createRequestMemo(1),
      key = memoToken<number>(),
      other = memoToken<number>();
    let reject!: (reason: unknown) => void;
    const old = memo.get(
      key,
      () =>
        new Promise<number>((_, r) => {
          reject = r;
        }),
    );
    await Promise.resolve();
    memo.invalidate(key);
    expect(await memo.get(key, () => 2)).toBe(2);
    reject(Error("old"));
    await expect(old).rejects.toThrow();
    expect(await memo.get(key, () => 3)).toBe(2);
    expect(await memo.get(other, () => 4)).toBe(4);
    expect(await memo.get(other, () => 5)).toBe(5);
  });
});

const url = "https://endless-codex.com/api/v1/version";
function fixture() {
  let now = 1_800_000_000_000;
  const entries = new Map<string, Response>();
  const cache: DataCache = {
    match: vi.fn(async (key: RequestInfo) => entries.get((key as Request).url)?.clone()),
    put: vi.fn(async (key: RequestInfo, value: Response) => {
      entries.set((key as Request).url, value.clone());
    }),
    delete: vi.fn(async (key: RequestInfo) => entries.delete((key as Request).url)),
  };
  const diagnostic = vi.fn();
  const open = vi.fn(async () => cache);
  const get = async (
    request = new Request(url),
    enabled = true,
    environment = "test" as "test" | "development",
  ) => {
    const deadline = createDeadline(1000);
    try {
      return await getPublicVersion({
        request,
        enabled,
        environment,
        deadline,
        open,
        diagnostic,
        now: () => now,
      });
    } finally {
      deadline.dispose();
    }
  };
  return {
    entries,
    cache,
    get,
    open,
    diagnostic,
    advance: (ms: number) => {
      now += ms;
    },
    now: () => now,
  };
}
describe("public build metadata cache", () => {
  it("uses only a fixed versioned key, hits, expires and invalidates locally", async () => {
    const f = fixture();
    expect(await f.get()).toEqual(createVersionResponse());
    expect(await f.get()).toEqual(createVersionResponse());
    expect(f.cache.put).toHaveBeenCalledTimes(1);
    expect(f.diagnostic.mock.calls).toEqual([["miss"], ["hit"]]);
    expect(publicVersionKey("test").url).not.toBe(publicVersionKey("development").url);
    await f.get(new Request(url), true, "development");
    expect(f.entries.size).toBe(2);
    f.advance(PUBLIC_VERSION_TTL_SECONDS * 1000);
    await f.get();
    expect(f.cache.put).toHaveBeenCalledTimes(3);
    expect(await invalidatePublicVersion(f.cache, "test", f.diagnostic)).toBe(true);
    expect(await invalidatePublicVersion(f.cache, "test", f.diagnostic)).toBe(false);
    expect(f.entries.size).toBe(1);
  });
  it("bypasses credentials, query variants, conditional/range headers, methods and disabled cache", async () => {
    const f = fixture();
    const requests = [
      new Request(url + "?secret=fixture"),
      new Request(url, { method: "HEAD" }),
      new Request(url + "/other"),
      ...["authorization", "cookie", "range", "if-none-match", "cache-control", "pragma"].map(
        (h) => new Request(url, { headers: { [h]: "fixture" } }),
      ),
    ];
    for (const req of requests) {
      expect(isPublicVersionEligible(req)).toBe(false);
      expect(await f.get(req)).toEqual(createVersionResponse());
    }
    await f.get(new Request(url), false);
    expect(f.open).not.toHaveBeenCalled();
  });
  it("never serves corrupt, oversized, expired or wrong-build data", async () => {
    const f = fixture(),
      key = publicVersionKey("test").url;
    const value = createVersionResponse();
    for (const body of [
      "not-json",
      "x".repeat(1025),
      JSON.stringify({ expiresAt: f.now() + 1, value: { ...value, version: "9.9.9" } }),
      JSON.stringify({ expiresAt: f.now() + 999999, value }),
      JSON.stringify({ expiresAt: f.now() - 1, value }),
      JSON.stringify({ expiresAt: f.now() + 1, value: { ...value, private: "fixture" } }),
    ]) {
      f.entries.set(key, new Response(body));
      expect(await f.get()).toEqual(value);
    }
    f.entries.set(key, new Response("fixture", { status: 500 }));
    expect(await f.get()).toEqual(value);
    f.entries.set(key, new Response("fixture", { headers: { "Set-Cookie": "fixture" } }));
    expect(await f.get()).toEqual(value);
  });
  it("falls back on backend failure and timeout, not on request cancellation", async () => {
    const f = fixture();
    f.open.mockRejectedValueOnce(Error("secret"));
    expect(await f.get()).toEqual(createVersionResponse());
    f.open.mockImplementationOnce(() => new Promise(() => {}));
    expect(await f.get()).toEqual(createVersionResponse());
    vi.mocked(f.cache.put).mockRejectedValueOnce(Error("secret"));
    expect(await f.get()).toEqual(createVersionResponse());
    vi.mocked(f.cache.delete).mockRejectedValueOnce(Error("secret"));
    expect(await invalidatePublicVersion(f.cache, "test", f.diagnostic)).toBe(false);
    expect(JSON.stringify(f.diagnostic.mock.calls)).not.toContain("secret");
    const controller = new AbortController();
    controller.abort();
    const deadline = createDeadline(1000, controller.signal);
    try {
      await expect(
        getPublicVersion({
          request: new Request(url),
          environment: "test",
          enabled: true,
          deadline,
          open: f.open,
          diagnostic: f.diagnostic,
        }),
      ).rejects.toThrow();
    } finally {
      deadline.dispose();
    }
  });
  it("cancels a stalled cache response and returns authoritative metadata", async () => {
    const f = fixture();
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull() {
        return new Promise(() => {});
      },
      cancel() {
        cancelled = true;
      },
    });
    vi.mocked(f.cache.match).mockResolvedValueOnce(new Response(stream));
    expect(await f.get()).toEqual(createVersionResponse());
    expect(cancelled).toBe(true);
    expect(f.diagnostic).toHaveBeenCalledWith("error");
  });

  it("keeps HTTP metadata private and fresh, including on cache failure", async () => {
    const records: unknown[] = [];
    const app = createApp(undefined, (record) => {
      records.push(record);
    });
    const env = { APP_ENV: "test", CACHE_PUBLIC_VERSION_ENABLED: "true" } as unknown as Env;
    const a = await app.request(url, {}, env),
      b = await app.request(url, {}, env);
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual(await b.json());
    expect(a.headers.get("cache-control")).toBe("no-store");
    expect(a.headers.get("x-request-id")).not.toBe(b.headers.get("x-request-id"));
    expect(records).toContainEqual(
      expect.objectContaining({
        event: "cache.public_version",
        outcome: "error",
        environment: "test",
      }),
    );
  });
});
