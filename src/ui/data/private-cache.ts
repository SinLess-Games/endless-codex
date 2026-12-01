import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { z } from "zod";
import { privateResourceKey } from "./resource-model";

/**
 * In-memory read policy for future authenticated adapters. A validated scope
 * names a cache entry; it is not proof of identity or authorization.
 * The supplied loader must enforce the trusted session and consume its signal.
 */
export function privateReadOptions<T extends z.ZodType>(
  scope: unknown,
  resource: string,
  schema: T,
  load: (signal: AbortSignal) => Promise<unknown>,
) {
  return queryOptions({
    queryKey: privateResourceKey(scope, resource),
    queryFn: async ({ signal }): Promise<z.output<T>> => {
      signal.throwIfAborted();
      const response = await load(signal);
      signal.throwIfAborted();
      return schema.parse(response);
    },
    staleTime: 0,
    gcTime: 5 * 60 * 1000,
    retry: false,
    networkMode: "online",
  });
}

/** Call after an authoritative mutation, with every affected resource key. */
export async function invalidatePrivateResource(
  client: QueryClient,
  scope: unknown,
  resource: string,
) {
  const filter = { queryKey: privateResourceKey(scope, resource), exact: true };
  await client.cancelQueries(filter);
  await client.invalidateQueries({ ...filter, refetchType: "none" });
}

// Auth must stop/unmount private readers and revoke the old scope before this
// cleanup, and await it before mounting the next session. No private router exists.
export async function clearPrivateCache(client: QueryClient) {
  await client.cancelQueries({ queryKey: ["private"] });
  client.removeQueries({ queryKey: ["private"] });
}
