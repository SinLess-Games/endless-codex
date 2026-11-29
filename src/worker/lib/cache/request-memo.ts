/** Request-owned memoization. Tokens are typed, fixed, and never derived from user input. */
export interface MemoToken<T> {
  readonly id: symbol;
  readonly type?: T;
}
export const memoToken = <T>(): MemoToken<T> => Object.freeze({ id: Symbol() });

export function createRequestMemo(maxEntries = 32) {
  if (!Number.isInteger(maxEntries) || maxEntries < 1 || maxEntries > 32)
    throw new RangeError("Invalid memo capacity");
  const values = new Map<symbol, Promise<unknown>>();
  return {
    get<T>(token: MemoToken<T>, load: () => T | Promise<T>): Promise<T> {
      const existing = values.get(token.id);
      if (existing) return existing as Promise<T>;
      const promise = Promise.resolve().then(load);
      if (values.size < maxEntries) {
        values.set(token.id, promise);
        void promise.catch(() => {
          if (values.get(token.id) === promise) values.delete(token.id);
        });
      }
      return promise;
    },
    invalidate<T>(token: MemoToken<T>): void {
      values.delete(token.id);
    },
  };
}
export type RequestMemo = ReturnType<typeof createRequestMemo>;
