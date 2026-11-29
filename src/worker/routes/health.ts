import { APPLICATION_VERSION, SERVICE_NAME } from "@/shared/constants/application";
import { healthResponseSchema, type HealthResponse } from "@/shared/schemas/system";

/** Liveness only: no database or upstream readiness assertions. */
export function createHealthResponse(): HealthResponse {
  return healthResponseSchema.parse({
    status: "ok",
    service: SERVICE_NAME,
    version: APPLICATION_VERSION,
    timestamp: new Date().toISOString(),
  });
}
