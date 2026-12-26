import { API_PATHS } from "@/shared/constants/api";

/** Application budgets, not Cloudflare CPU limits. Future workloads opt in explicitly. */
export const OPERATION_TIMEOUT_MS = Object.freeze({
  health: 5_000,
  query: 15_000,
  mutation: 30_000,
  authentication: 15_000,
  database: 10_000,
  external: 30_000,
  ai: 120_000,
  file: 120_000,
});

export function selectHttpTimeout(path: string, method: string): number {
  if (
    path === API_PATHS.health ||
    path === API_PATHS.infrastructureHealth ||
    path === API_PATHS.detailedHealth
  ) {
    return OPERATION_TIMEOUT_MS.health;
  }
  if (path === "/api/v1/trpc/ai.narrate" && method === "POST") return OPERATION_TIMEOUT_MS.ai;
  return method === "GET" || method === "HEAD" || method === "OPTIONS"
    ? OPERATION_TIMEOUT_MS.query
    : OPERATION_TIMEOUT_MS.mutation;
}
