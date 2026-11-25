import { z } from "zod";

export const ValidationIssueDto = z.object({
  path: z.array(z.union([z.string(), z.number()])),
  message: z.string(),
});

export const ApiErrorDto = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  requestId: z.string().min(1).optional(),
  validationIssues: z.array(ValidationIssueDto).optional(),
});

export type ValidationIssue = z.infer<typeof ValidationIssueDto>;
export type ApiError = z.infer<typeof ApiErrorDto>;
