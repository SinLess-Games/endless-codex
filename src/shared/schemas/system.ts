import { z } from "zod";
import { API_VERSION, MAX_PING_MESSAGE_LENGTH } from "@/shared/constants/api";
import { SERVICE_NAME } from "@/shared/constants/application";
import {
  applicationVersionSchema,
  requestIdSchema,
  timestampSchema,
} from "@/shared/schemas/common";

export const healthResponseSchema = z.strictObject({
  status: z.literal("ok"),
  service: z.literal(SERVICE_NAME),
  version: applicationVersionSchema,
  timestamp: timestampSchema,
});

export const detailedHealthComponentSchema = z.strictObject({
  status: z.enum(["ok", "degraded", "unhealthy", "unknown", "not_configured"]),
  durationMs: z.number().int().nonnegative().max(10_000).optional(),
});

export const detailedHealthResponseSchema = z.strictObject({
  status: z.enum(["healthy", "degraded", "unhealthy"]),
  service: z.literal(SERVICE_NAME),
  version: applicationVersionSchema,
  timestamp: timestampSchema,
  checks: z.strictObject({
    runtime: detailedHealthComponentSchema,
    database: detailedHealthComponentSchema,
    kv: detailedHealthComponentSchema,
    queues: detailedHealthComponentSchema,
  }),
});

export const versionResponseSchema = z.strictObject({
  service: z.literal(SERVICE_NAME),
  version: applicationVersionSchema,
  apiVersion: z.literal(API_VERSION),
});

const pingMessageSchema = z.string().max(MAX_PING_MESSAGE_LENGTH);

export const pingInputSchema = z
  .strictObject({
    message: pingMessageSchema.optional(),
  })
  .optional();

export const pingResponseSchema = z.strictObject({
  message: pingMessageSchema.nullable(),
  requestId: requestIdSchema,
  timestamp: timestampSchema,
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type DetailedHealthResponse = z.infer<typeof detailedHealthResponseSchema>;
export type DetailedHealthComponent = z.infer<typeof detailedHealthComponentSchema>;
export type VersionResponse = z.infer<typeof versionResponseSchema>;
export type PingInput = z.input<typeof pingInputSchema>;
export type PingResponse = z.infer<typeof pingResponseSchema>;
