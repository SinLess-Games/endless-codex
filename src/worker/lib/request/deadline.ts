import { ClientCancelledError, DeadlineExceededError } from "@/worker/lib/errors/app-error";

export interface RequestDeadline {
  readonly expiresAt: number;
  readonly signal: AbortSignal;
  remainingMs(): number;
  throwIfAborted(): void;
  dispose(): void;
}

/**
 * Cooperative cancellation only: never race a mutable Hono context against a timer.
 * Consumers must pass signal to cancellable I/O and check it before side effects.
 */
export function createDeadline(
  timeoutMs: number,
  clientSignal?: AbortSignal,
  startedAt = Date.now(),
): RequestDeadline {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2_147_483_647) {
    throw new RangeError("Invalid operation deadline.");
  }

  const expiresAt = startedAt + timeoutMs;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const remainingMs = () => Math.max(0, expiresAt - Date.now());
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (timer !== undefined) clearTimeout(timer);
    clientSignal?.removeEventListener("abort", cancel);
  };
  const abort = (reason: ClientCancelledError | DeadlineExceededError) => {
    if (!disposed && !controller.signal.aborted) {
      controller.abort(reason);
      dispose();
    }
  };
  const cancel = () => abort(new ClientCancelledError());

  if (clientSignal?.aborted) {
    cancel();
  } else if (remainingMs() === 0) {
    abort(new DeadlineExceededError());
  } else {
    clientSignal?.addEventListener("abort", cancel, { once: true });
    timer = setTimeout(() => abort(new DeadlineExceededError()), remainingMs());
  }

  return Object.freeze({
    expiresAt,
    signal: controller.signal,
    remainingMs,
    throwIfAborted() {
      if (!disposed && remainingMs() === 0) abort(new DeadlineExceededError());
      controller.signal.throwIfAborted();
    },
    dispose,
  });
}
