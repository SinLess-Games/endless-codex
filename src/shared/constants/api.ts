export const API_VERSION = "v1" as const;
export const API_ROOT = "/api" as const;
export const VERSIONED_API_ROOT = `${API_ROOT}/${API_VERSION}` as const;

export const API_PATHS = {
  legacy: `${API_ROOT}/`,
  infrastructureHealth: `${API_ROOT}/health`,
  health: `${VERSIONED_API_ROOT}/health`,
  detailedHealth: `${VERSIONED_API_ROOT}/health/detailed`,
  version: `${VERSIONED_API_ROOT}/version`,
  trpc: `${VERSIONED_API_ROOT}/trpc`,
  otlpMetrics: `${VERSIONED_API_ROOT}/otlp/v1/metrics`,
  otlpLogs: `${VERSIONED_API_ROOT}/otlp/v1/logs`,
  otlpTraces: `${VERSIONED_API_ROOT}/otlp/v1/traces`,
} as const;

export const MAX_PING_MESSAGE_LENGTH = 256;

/** Maximum procedure count shared by the client and Worker. */
export const MAX_TRPC_BATCH_ITEMS = 10;
