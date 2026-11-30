import type { QueryClient } from "@tanstack/react-query";
// Future auth lifecycle must call this on sign-out/scope switch before rendering private views.
// No real private query is currently enabled. Public diagnostic keys are preserved.
export async function clearPrivateCache(client: QueryClient) {
  await client.cancelQueries({ queryKey: ["private"] });
  client.removeQueries({ queryKey: ["private"] });
}
