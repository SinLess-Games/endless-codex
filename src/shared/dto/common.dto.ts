import { z } from "zod";

export const RequestMetadataDto = z.object({
  requestId: z.string().min(1),
  traceId: z.string().min(1).optional(),
});

export type RequestMetadata = z.infer<typeof RequestMetadataDto>;
