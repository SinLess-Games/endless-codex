import { z } from "zod";
import { VERSIONED_API_ROOT } from "@/shared/constants/api";

export const campaignSocketPath = VERSIONED_API_ROOT + "/campaign-sync/live";
export const campaignSocketHintSchema = z.strictObject({
  version: z.literal(1),
  type: z.literal("check"),
});
