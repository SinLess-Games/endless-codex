import { afterEach, describe, expect, it, vi } from "vitest";
import { selectHttpTimeout, OPERATION_TIMEOUT_MS } from "@/worker/config/timeouts";
import { ClientCancelledError, DeadlineExceededError } from "@/worker/lib/errors/app-error";
import { createDeadline } from "@/worker/lib/request/deadline";

afterEach(() => vi.useRealTimers());

describe("operation deadlines", () => {
  it("selects approved health, query and mutation budgets", () => {
    expect(selectHttpTimeout("/api/health", "GET")).toBe(5_000);
    expect(selectHttpTimeout("/api/v1/health", "HEAD")).toBe(5_000);
    expect(selectHttpTimeout("/api/v1/version", "GET")).toBe(15_000);
    expect(selectHttpTimeout("/api/v1/example", "POST")).toBe(30_000);
    expect(selectHttpTimeout("/api/v1/trpc/ai.narrate", "POST")).toBe(120_000);
    expect(OPERATION_TIMEOUT_MS.ai).toBe(120_000);
    expect(OPERATION_TIMEOUT_MS.database).toBe(10_000);
  });

  it("aborts on the deadline and clears timers", () => {
    vi.useFakeTimers();
    const scope = createDeadline(50);
    vi.advanceTimersByTime(49);
    expect(scope.remainingMs()).toBe(1);
    expect(scope.signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect(scope.signal.reason).toBeInstanceOf(DeadlineExceededError);
    expect(() => scope.throwIfAborted()).toThrow(DeadlineExceededError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("propagates disconnect without copying the untrusted reason", () => {
    vi.useFakeTimers();
    const client = new AbortController();
    const scope = createDeadline(50, client.signal);
    client.abort("private");
    expect(scope.signal.reason).toBeInstanceOf(ClientCancelledError);
    expect(scope.signal.reason.message).not.toContain("private");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("handles a request already cancelled before initialization", () => {
    vi.useFakeTimers();
    const client = new AbortController();
    client.abort();
    const scope = createDeadline(50, client.signal);
    expect(() => scope.throwIfAborted()).toThrow(ClientCancelledError);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("cleans up listeners and timers when completed", () => {
    vi.useFakeTimers();
    const client = new AbortController();
    const scope = createDeadline(50, client.signal);
    scope.dispose();
    scope.dispose();
    client.abort();
    vi.advanceTimersByTime(100);
    expect(scope.signal.aborted).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("rejects invalid duration and immediately expires an exhausted budget", () => {
    vi.useFakeTimers();
    expect(() => createDeadline(0)).toThrow(RangeError);
    expect(() => createDeadline(Infinity)).toThrow(RangeError);
    const scope = createDeadline(50, undefined, Date.now() - 50);
    expect(() => scope.throwIfAborted()).toThrow(DeadlineExceededError);
    expect(vi.getTimerCount()).toBe(0);
  });
});
