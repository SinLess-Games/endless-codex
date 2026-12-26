import { z } from "zod";
export const aiTurnDraftSchema = z.strictObject({
  operationId: z.uuid(),
  expectedBranch: z.number().int().nonnegative(),
  action: z.string().trim().min(1).max(500),
});
export const aiTurnOutputSchema = z.strictObject({
  model: z.string(),
  narration: z.string().min(1).max(5000),
  usage: z
    .strictObject({
      inputTokens: z.number().int().nonnegative(),
      outputTokens: z.number().int().nonnegative(),
    })
    .nullable(),
  branch: z.number().int().nonnegative(),
  state: z.literal("proposed"),
});
