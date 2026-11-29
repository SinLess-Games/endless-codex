import { describe, expect, it } from "vitest";
import { readWorkerConfig } from "@/worker/config/environment";

describe("Worker configuration", () => {
  it("defaults safely to production", () => {
    expect(readWorkerConfig({})).toEqual({ environment: "production", logLevel: "info" });
  });

  it("supports environment-specific defaults and explicit overrides", () => {
    expect(readWorkerConfig({ APP_ENV: "development" }).logLevel).toBe("debug");
    expect(readWorkerConfig({ APP_ENV: "test" }).logLevel).toBe("debug");
    expect(readWorkerConfig({ APP_ENV: "staging" }).logLevel).toBe("info");
    expect(readWorkerConfig({ APP_ENV: "production", LOG_LEVEL: "warn" }).logLevel).toBe("warn");
  });

  it("does not retain unrelated bindings or secrets", () => {
    const config = readWorkerConfig({ APP_ENV: "development", SECRET: "private", DB: {} });
    expect(config).toEqual({ environment: "development", logLevel: "debug" });
    expect(Object.isFrozen(config)).toBe(true);
  });

  it("rejects malformed configuration without revealing values", () => {
    expect(() => readWorkerConfig(null)).toThrow("Invalid Worker configuration object.");
    expect(() => readWorkerConfig({ APP_ENV: "private-secret" })).toThrow(
      /^Invalid Worker configuration: APP_ENV\.$/,
    );
    expect(() => readWorkerConfig({ LOG_LEVEL: 1 })).toThrow(
      /^Invalid Worker configuration: LOG_LEVEL\.$/,
    );
  });
});
