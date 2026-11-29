import { describe, expect, it } from "vitest";
import { API_PATHS } from "@/shared/constants/api";
import { APPLICATION_VERSION } from "@/shared/constants/application";
import { applicationVersionSchema } from "@/shared/schemas/common";
import { apiErrorSchema } from "@/shared/schemas/errors";
import {
  healthResponseSchema,
  pingInputSchema,
  pingResponseSchema,
  versionResponseSchema,
} from "@/shared/schemas/system";

const requestId = "b5a47d9a-47d3-4e39-a213-836ad28f1042";
const timestamp = "2026-11-24T12:00:00.000Z";

describe("shared API contracts", () => {
  it("uses explicit v1 paths", () => {
    expect(API_PATHS.trpc).toBe("/api/v1/trpc");
    expect(API_PATHS.health).toBe("/api/v1/health");
    expect(API_PATHS.legacy).toBe("/api/");
  });

  it("validates health and rejects unexpected fields", () => {
    const health = {
      status: "ok",
      service: "endless-codex",
      version: APPLICATION_VERSION,
      timestamp,
    };
    expect(healthResponseSchema.safeParse(health).success).toBe(true);
    expect(healthResponseSchema.safeParse({ ...health, secret: "private" }).success).toBe(false);
    expect(healthResponseSchema.safeParse({ ...health, timestamp: "yesterday" }).success).toBe(
      false,
    );
  });

  it("keeps application and API versions independent", () => {
    expect(
      versionResponseSchema.safeParse({
        service: "endless-codex",
        version: "2.5.0",
        apiVersion: "v1",
      }).success,
    ).toBe(true);
    expect(
      versionResponseSchema.safeParse({
        service: "endless-codex",
        version: "2.5.0",
        apiVersion: "v2",
      }).success,
    ).toBe(false);
  });

  it("rejects numeric prerelease identifiers with leading zeroes", () => {
    expect(applicationVersionSchema.safeParse("1.2.3-01").success).toBe(false);
    expect(applicationVersionSchema.safeParse("1.2.3-alpha.01").success).toBe(false);
    expect(applicationVersionSchema.safeParse("1.2.3-alpha.0+001").success).toBe(true);
    expect(applicationVersionSchema.safeParse("1.2.3-01alpha").success).toBe(true);
  });

  it("bounds ping input without coercing values", () => {
    expect(pingInputSchema.safeParse(undefined).success).toBe(true);
    expect(pingInputSchema.safeParse({ message: "a".repeat(256) }).success).toBe(true);
    expect(pingInputSchema.safeParse({ message: "a".repeat(257) }).success).toBe(false);
    expect(pingInputSchema.safeParse({ message: 123 }).success).toBe(false);
    expect(pingInputSchema.safeParse({ extra: true }).success).toBe(false);
  });

  it("requires valid correlation IDs in ping responses", () => {
    expect(pingResponseSchema.safeParse({ message: null, requestId, timestamp }).success).toBe(
      true,
    );
    expect(
      pingResponseSchema.safeParse({ message: null, requestId: "invalid", timestamp }).success,
    ).toBe(false);
  });

  it("rejects stack traces, nested details and excessive detail fields", () => {
    const error = {
      code: "BAD_REQUEST",
      category: "VALIDATION",
      message: "Invalid input.",
      requestId,
      timestamp,
      retryable: false,
    };
    expect(apiErrorSchema.safeParse({ ...error, details: { available: 4 } }).success).toBe(true);
    expect(apiErrorSchema.safeParse({ ...error, stack: "private" }).success).toBe(false);
    expect(
      apiErrorSchema.safeParse({ ...error, details: { nested: { secret: true } } }).success,
    ).toBe(false);
    expect(
      apiErrorSchema.safeParse({
        ...error,
        details: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`key${i}`, true])),
      }).success,
    ).toBe(false);
  });
});
