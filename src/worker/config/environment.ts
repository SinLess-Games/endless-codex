import { z } from "zod";

const environmentSchema = z.strictObject({
  APP_ENV: z.enum(["development", "test", "staging", "production"]).default("production"),
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).optional(),
});

export type AppEnvironment = z.infer<typeof environmentSchema>["APP_ENV"];
export type LogLevel = NonNullable<z.infer<typeof environmentSchema>["LOG_LEVEL"]>;

export interface WorkerConfig {
  readonly environment: AppEnvironment;
  readonly logLevel: LogLevel;
}

/** Read only explicitly supported configuration, never the entire binding object into logs. */
export function readWorkerConfig(bindings: unknown): WorkerConfig {
  if (typeof bindings !== "object" || bindings === null || Array.isArray(bindings)) {
    throw new Error("Invalid Worker configuration object.");
  }

  const source = bindings as Record<string, unknown>;
  const result = environmentSchema.safeParse({
    APP_ENV: source.APP_ENV,
    LOG_LEVEL: source.LOG_LEVEL,
  });

  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
    throw new Error(`Invalid Worker configuration: ${fields.join(", ")}.`);
  }

  const { APP_ENV, LOG_LEVEL } = result.data;
  return Object.freeze({
    environment: APP_ENV,
    logLevel: LOG_LEVEL ?? (APP_ENV === "development" || APP_ENV === "test" ? "debug" : "info"),
  });
}
