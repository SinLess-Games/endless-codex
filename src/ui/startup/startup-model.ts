/** Deduplicate only the in-flight frontend module load, never a server/session read.
 * Successful imports are already memoized by the JS module runtime.
 * Rejected/timed-out attempts are evicted so a manual retry can try again.
 * An import cannot be cancelled; ignore late completion from expired attempts.
 */
export function createStartupLoader<T>(load: () => Promise<T>, timeoutMs = 15_000) {
  let pending: Promise<T> | undefined;
  return (): Promise<T> => {
    if (pending) return pending;
    let timer: ReturnType<typeof setTimeout>;
    const work = Promise.resolve().then(load);
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Startup deadline exceeded")), timeoutMs);
    });
    const attempt = Promise.race([work, deadline]).finally(() => {
      clearTimeout(timer);
      if (pending === attempt) pending = undefined;
    });
    pending = attempt;
    return attempt;
  };
}
