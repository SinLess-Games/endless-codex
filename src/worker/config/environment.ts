import { z } from "zod";

const environmentSchema = z.strictObject({
  APP_ENV: z.enum(["development", "test", "staging", "production"]).default("production"),
});

export type AppEnvironment = z.infer<typeof environmentSchema>["APP_ENV"];

export interface WorkerConfig {
  readonly environment: AppEnvironment;
}

/** Read only explicitly supported configuration, never the entire binding object into logs. */
export function readWorkerConfig(bindings: unknown): WorkerConfig {
  if (typeof bindings !== "object" || bindings === null || Array.isArray(bindings)) {
    throw new Error("Invalid Worker configuration object.");
  }

  const source = bindings as Record<string, unknown>;
  const result = environmentSchema.safeParse({
    APP_ENV: source.APP_ENV,
  });

  if (!result.success) {
    const fields = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
    throw new Error(`Invalid Worker configuration: ${fields.join(", ")}.`);
  }

  const { APP_ENV } = result.data;
  return Object.freeze({
    environment: APP_ENV,
  });
}
