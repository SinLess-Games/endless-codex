import { z } from "zod";
export type ResourceState<T> =
  | { kind: "unavailable" }
  | { kind: "idle" }
  | { kind: "loading"; previous?: T }
  | { kind: "ready"; data: T; confirmedAt: number }
  | { kind: "error"; previous?: T; retryable: boolean }
  | { kind: "cancelled"; previous?: T };
export const privateScopeSchema = z.strictObject({
  accountId: z.string().uuid(),
  sessionEpoch: z.string().uuid(),
  campaignId: z.string().uuid().nullable(),
});
export type PrivateScope = z.infer<typeof privateScopeSchema>;
// An explicit authenticated scope must be provided by a future trusted auth adapter.
// This function does not authenticate, authorize or enable a request.
export function privateResourceKey(scope: unknown, resource: string) {
  const parsed = privateScopeSchema.parse(scope);
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(resource)) throw Error("Invalid resource");
  return ["private", parsed.accountId, parsed.sessionEpoch, parsed.campaignId, resource] as const;
}
export function previousData<T>(state: ResourceState<T>): T | undefined {
  return state.kind === "ready"
    ? state.data
    : state.kind === "loading" || state.kind === "error" || state.kind === "cancelled"
      ? state.previous
      : undefined;
}
export function resourceStart<T>(state: ResourceState<T>): ResourceState<T> {
  return { kind: "loading", previous: previousData(state) };
}
export function resourceFail<T>(state: ResourceState<T>, retryable: boolean): ResourceState<T> {
  return { kind: "error", previous: previousData(state), retryable };
}
export function resourceCancel<T>(state: ResourceState<T>): ResourceState<T> {
  return { kind: "cancelled", previous: previousData(state) };
}
export function resourceReady<T>(data: T, confirmedAt: number): ResourceState<T> {
  return { kind: "ready", data, confirmedAt };
}
