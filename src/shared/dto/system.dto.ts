import { z } from "zod";

export const PingResponseDto = z.object({
  message: z.literal("pong"),
  timestamp: z.iso.datetime(),
});

export const VersionResponseDto = z.object({
  apiVersion: z.string().min(1),
  applicationVersion: z.string().min(1),
  minimumClientVersion: z.string().min(1),
});

export type PingResponse = z.infer<typeof PingResponseDto>;
export type VersionResponse = z.infer<typeof VersionResponseDto>;
