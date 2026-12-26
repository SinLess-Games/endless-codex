import { describe, expect, it } from "vitest";
import { readWorkerConfig } from "@/worker/config/environment";

describe("Worker configuration", () => {
  it("defaults safely to production", () => {
    expect(readWorkerConfig({})).toEqual({ environment: "production" });
  });

  it("supports explicit environments", () => {
    for (const environment of ["development", "test", "staging", "production"])
      expect(readWorkerConfig({ APP_ENV: environment })).toEqual({ environment });
  });

  it("does not retain unrelated bindings or secrets", () => {
    const config = readWorkerConfig({ APP_ENV: "development", SECRET: "private", DB: {} });
    expect(config).toEqual({ environment: "development" });
    expect(Object.isFrozen(config)).toBe(true);
  });

  it("rejects malformed configuration without revealing values", () => {
    expect(() => readWorkerConfig(null)).toThrow("Invalid Worker configuration object.");
    expect(() => readWorkerConfig({ APP_ENV: "private-secret" })).toThrow(
      /^Invalid Worker configuration: APP_ENV\.$/,
    );
  });
});
