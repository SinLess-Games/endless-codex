/** Explicit request-harness environment: no native rate limit binding is required in tests. */
export const TEST_WORKER_ENV = { APP_ENV: "test", LOG_LEVEL: "info" } as never;
