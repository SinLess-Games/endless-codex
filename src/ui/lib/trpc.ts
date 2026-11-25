import { QueryClient } from "@tanstack/react-query";
import { isTauri } from "@tauri-apps/api/core";
import { createTRPCClient, httpBatchLink } from "@trpc/client";
import { createTRPCOptionsProxy } from "@trpc/tanstack-react-query";
import type { AppRouter } from "@/worker/trpc/root";
import { API_PATHS } from "@/shared/constants/api";
import { PRODUCTION_ORIGIN } from "@/shared/constants/application";

/** Web requests stay same-origin; packaged desktop calls the hosted v1 API. */
export function resolveTrpcUrl(desktop = isTauri()): string {
  return desktop ? `${PRODUCTION_ORIGIN}${API_PATHS.trpc}` : API_PATHS.trpc;
}

export const queryClient = new QueryClient();

export const trpcClient = createTRPCClient<AppRouter>({
  links: [
    httpBatchLink({
      url: resolveTrpcUrl(),
    }),
  ],
});

export const trpc = createTRPCOptionsProxy<AppRouter>({
  client: trpcClient,
  queryClient,
});
