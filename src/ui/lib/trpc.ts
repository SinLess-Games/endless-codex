import { QueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query";
import type { AppRouter } from "@/worker/trpc/root";
import { API_PATHS, MAX_TRPC_BATCH_ITEMS } from "@/shared/constants/api";
import { PRODUCTION_ORIGIN } from "@/shared/constants/application";

/** Development WebViews use Vite; only packaged builds use the hosted API. */
export function resolveTrpcUrl(desktop = isTauri(), development = import.meta.env.DEV): string {
  return desktop && !development ? `${PRODUCTION_ORIGIN}${API_PATHS.trpc}` : API_PATHS.trpc;
}

/** The shared client honors the server's batch cap before making requests. */
export function createSystemApiClient(
  url = resolveTrpcUrl(),
  transport: typeof fetch = globalThis.fetch.bind(globalThis),
) {
  return createTRPCClient<AppRouter>({
    links: [
      httpBatchLink({
        url,
        maxItems: MAX_TRPC_BATCH_ITEMS,
        fetch: (input, init) => transport(input, { ...init, credentials: "omit" }),
      }),
    ],
  });
}

export const queryClient = new QueryClient();
export const trpcClient = createSystemApiClient();

export const trpc = createTRPCOptionsProxy<AppRouter>({
  client: trpcClient,
  queryClient,
});
