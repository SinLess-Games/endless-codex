import { z } from "zod";

export const PaginationInputDto = z.object({
  limit: z.number().int().min(1).max(100).default(20),
  cursor: z.string().min(1).optional(),
});

export const PaginationOutputDto = z.object({
  nextCursor: z.string().min(1).nullable(),
  hasMore: z.boolean(),
});

export type PaginationInput = z.input<typeof PaginationInputDto>;
export type PaginationParameters = z.output<typeof PaginationInputDto>;
export type PaginationOutput = z.infer<typeof PaginationOutputDto>;
