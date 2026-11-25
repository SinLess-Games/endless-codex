import { describe, expect, it } from "vitest";
import { API_PATHS, API_VERSION } from "@/shared/constants/api";
import { APPLICATION_VERSION } from "@/shared/constants/application";
import { PingResponseDto, VersionResponseDto } from "@/shared/dto";
import { createApp } from "@/worker/app";

describe("desktop API v1 compatibility contract", () => {
  it("keeps the API major version independent of the application release", () => {
    expect(API_VERSION).toBe("v1");
    expect(API_PATHS.trpc).toBe("/api/v1/trpc");
    expect(API_PATHS.version).toBe("/api/v1/version");
  });

  it("serves a stable, parseable version handshake for desktop clients", async () => {
    const response = await createApp().request("/api/v1/trpc/system.version", undefined, {});
    expect(response.status).toBe(200);
    const payload = await response.json() as { result: { data: unknown } };
    const version = VersionResponseDto.parse(payload.result.data);
    expect(version.apiVersion).toBe(API_VERSION);
    expect(version.applicationVersion).toBe(APPLICATION_VERSION);
    expect(version.minimumClientVersion).toBeTruthy();
  });

  it("retains the v1 ping response shape consumed by older clients", async () => {
    const response = await createApp().request("/api/v1/trpc/system.ping", undefined, {});
    expect(response.status).toBe(200);
    const payload = await response.json() as { result: { data: unknown } };
    const ping = PingResponseDto.parse(payload.result.data);
    expect(ping.message).toBe("pong");
    expect(Number.isFinite(Date.parse(ping.timestamp))).toBe(true);
  });

  it("preserves infrastructure liveness separately from the versioned API", async () => {
    const app = createApp();
    const [infrastructure, versioned] = await Promise.all([
      app.request("/api/health", undefined, {}),
      app.request("/api/v1/health", undefined, {}),
    ]);
    expect(infrastructure.status).toBe(200);
    expect(versioned.status).toBe(200);
  });
});
