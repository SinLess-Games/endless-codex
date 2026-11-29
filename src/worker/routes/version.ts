import { API_VERSION } from "@/shared/constants/api";
import { APPLICATION_VERSION, SERVICE_NAME } from "@/shared/constants/application";
import { versionResponseSchema, type VersionResponse } from "@/shared/schemas/system";

export function createVersionResponse(): VersionResponse {
  return versionResponseSchema.parse({
    service: SERVICE_NAME,
    version: APPLICATION_VERSION,
    apiVersion: API_VERSION,
  });
}
