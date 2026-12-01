import { describe, expect, it, vi } from "vitest";
import { createStartupLoader } from "@/ui/startup/startup-model";

describe("native startup module lifecycle", () => {
  it("shares concurrent loads and does not retain completed promises", async () => {
    const load = vi.fn(async () => "ready");
    const initialize = createStartupLoader(load);
    const first = initialize();
    expect(initialize()).toBe(first);
    expect(await first).toBe("ready");
    expect(load).toHaveBeenCalledTimes(1);
    expect(await initialize()).toBe("ready");
    expect(load).toHaveBeenCalledTimes(2);
  });
  it("evicts synchronous and asynchronous failures for a manual retry", async () => {
    const load = vi
      .fn<() => Promise<string>>()
      .mockImplementationOnce(() => {
        throw new Error("sync");
      })
      .mockRejectedValueOnce(new Error("async"))
      .mockResolvedValueOnce("ready");
    const initialize = createStartupLoader(load);
    await expect(initialize()).rejects.toThrow("sync");
    await expect(initialize()).rejects.toThrow("async");
    await expect(initialize()).resolves.toBe("ready");
  });
  it("bounds a stalled load and prevents its late result from replacing a new attempt", async () => {
    vi.useFakeTimers();
    try {
      let finish!: (result: string) => void;
      const load = vi
        .fn<() => Promise<string>>()
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finish = resolve;
            }),
        )
        .mockResolvedValueOnce("new module");
      const initialize = createStartupLoader(load, 100);
      const expired = expect(initialize()).rejects.toThrow("Startup deadline exceeded");
      await vi.advanceTimersByTimeAsync(100);
      await expired;
      const next = initialize();
      finish("old module");
      await expect(next).resolves.toBe("new module");
      expect(load).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
