import { z } from "zod";
import { requestIdSchema, timestampSchema } from "@/shared/schemas/common";

export const errorCategorySchema = z.enum([
  "VALIDATION",
  "AUTHENTICATION",
  "AUTHORIZATION",
  "RESOURCE",
  "CONFLICT",
  "RATE_LIMIT",
  "BUSINESS_LOGIC",
  "INFRASTRUCTURE",
  "EXTERNAL_SERVICE",
  "INTERNAL",
]);

const safeDetailSchema = z.union([z.string().max(256), z.number(), z.boolean(), z.null()]);

export const apiErrorSchema = z.strictObject({
  code: z
    .string()
    .max(80)
    .regex(/^[A-Z][A-Z0-9_]*$/),
  category: errorCategorySchema,
  message: z.string().min(1).max(512),
  requestId: requestIdSchema,
  timestamp: timestampSchema,
  retryable: z.boolean(),
  details: z
    .record(z.string().min(1).max(64), safeDetailSchema)
    .refine((details) => Object.keys(details).length <= 20)
    .optional(),
});

export const httpErrorResponseSchema = z.strictObject({ error: apiErrorSchema });

export type ErrorCategory = z.infer<typeof errorCategorySchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;
export type HttpErrorResponse = z.infer<typeof httpErrorResponseSchema>;
