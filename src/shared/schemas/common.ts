import { z } from "zod";

export const requestIdSchema = z.uuid();
export const timestampSchema = z.iso.datetime();
export const applicationVersionSchema = z
  .string()
  .max(128)
  .regex(
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/,
  );

export type RequestId = z.infer<typeof requestIdSchema>;
export type Timestamp = z.infer<typeof timestampSchema>;
