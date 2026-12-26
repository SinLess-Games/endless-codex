import { hashOpaqueAuthToken } from "@/worker/lib/auth/opaque-token";

export const privateProfileDigest = (id: string) => hashOpaqueAuthToken("profile-cosmetics:" + id);
export const privateExportDigest = (id: string) => hashOpaqueAuthToken("private-export:" + id);

export const privateLoadoutKey = (digest: string) => "profiles/private/v1/" + digest + ".json";
export const privatePictureKey = (digest: string) =>
  "profiles/uploads/v1/pictures/" + digest + "/picture.png";
export const privateExportKey = (digest: string) =>
  "profiles/exports/v1/" + digest + "/latest.json";

export const privateExportPrefix = (digest: string) => "profiles/exports/v1/" + digest + "/";
export const privateExportJobKey = (digest: string, attempt: string) =>
  privateExportPrefix(digest) + "jobs/" + attempt + ".json";
