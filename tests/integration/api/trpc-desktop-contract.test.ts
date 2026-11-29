import { TEST_WORKER_ENV } from "../../helpers/worker-env";
import { describe, expect, it } from "vitest";
import { API_PATHS, API_VERSION } from "@/shared/constants/api";
import {
  APPLICATION_VERSION,
  MINIMUM_CLIENT_VERSION,
  PRODUCTION_ORIGIN,
} from "@/shared/constants/application";
import { resolveTrpcUrl } from "@/ui/lib/trpc";
import { PingResponseDto, VersionResponseDto } from "@/shared/dto";
import { createApp } from "@/worker/app";

describe("desktop API v1 compatibility contract", () => {
  it("uses relative requests on the web and the hosted API in packaged Tauri", () => {
    expect(resolveTrpcUrl(false, false)).toBe(API_PATHS.trpc);
    expect(resolveTrpcUrl(true, false)).toBe(`${PRODUCTION_ORIGIN}${API_PATHS.trpc}`);
  });

  it("uses Vite same-origin API in Tauri development", () => {
    expect(resolveTrpcUrl(true, true)).toBe(API_PATHS.trpc);
    expect(resolveTrpcUrl(false, true)).toBe(API_PATHS.trpc);
  });

  it("keeps the API major version independent of the application release", () => {
    expect(API_VERSION).toBe("v1");
    expect(API_PATHS.trpc).toBe("/api/v1/trpc");
    expect(API_PATHS.version).toBe("/api/v1/version");
  });

  it("serves a stable, parseable version handshake for desktop clients", async () => {
    const response = await createApp().request(
      "/api/v1/trpc/system.version",
      undefined,
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { result: { data: unknown } };
    const version = VersionResponseDto.parse(payload.result.data);
    expect(version.apiVersion).toBe(API_VERSION);
    expect(version.applicationVersion).toBe(APPLICATION_VERSION);
    expect(version.minimumClientVersion).toBe(MINIMUM_CLIENT_VERSION);
    expect(version.minimumClientVersion).toBe("0.1.0");
  });

  it("retains the v1 ping response shape consumed by older clients", async () => {
    const response = await createApp().request(
      "/api/v1/trpc/system.ping",
      undefined,
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as { result: { data: unknown } };
    const ping = PingResponseDto.parse(payload.result.data);
    expect(ping.message).toBe("pong");
    expect(Number.isFinite(Date.parse(ping.timestamp))).toBe(true);
  });

  it("preserves infrastructure liveness separately from the versioned API", async () => {
    const app = createApp();
    const [infrastructure, versioned] = await Promise.all([
      app.request("/api/health", undefined, TEST_WORKER_ENV),
      app.request("/api/v1/health", undefined, TEST_WORKER_ENV),
    ]);
    expect(infrastructure.status).toBe(200);
    expect(versioned.status).toBe(200);
  });
});
