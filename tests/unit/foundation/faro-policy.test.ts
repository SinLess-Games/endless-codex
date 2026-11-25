import { describe, expect, it } from "vitest";
import { resolveFaroBuildPolicy } from "@/lib/observability/faro-config";
import { resolveFaroPolicy, sanitizeFaroMeasurement } from "@/lib/observability/faro-policy";

const options = {
  enabled: "true",
  url: "https://faro-collector-example.grafana.net/collect/public-app-id",
  consent: true,
  platform: "web",
  environment: "production",
} as const;

describe("Faro privacy policy (SDK-independent)", () => {
  it("requires an explicit enable flag, web platform and end-user consent", () => {
    expect(resolveFaroPolicy(options)).not.toBeNull();
    expect(resolveFaroPolicy({ ...options, enabled: "false" })).toBeNull();
    expect(resolveFaroPolicy({ ...options, consent: false })).toBeNull();
    expect(resolveFaroPolicy({ ...options, platform: "desktop" })).toBeNull();
  });

  it.each([
    "http://example.grafana.net/collect",
    "https://example.grafana.net.attacker.example/collect",
    "https://secret@example.grafana.net/collect",
    "https://example.grafana.net/collect?token=private",
    "https://example.grafana.net/collect#private",
    "https://example.grafana.net/other",
    "https://example.grafana.net:8443/collect",
  ])("rejects unsafe collector URL %s", (url) => {
    expect(resolveFaroPolicy({ ...options, url })).toBeNull();
  });

  it("reconstructs only approved numeric vital measurements and trusted app metadata", () => {
    const result = sanitizeFaroMeasurement(
      {
        type: "measurement",
        payload: {
          type: "web-vitals",
          values: { lcp: 2500, cls: 0.05, private: 9, inp: Infinity, ttfb: -1 },
          context: { url: "private" },
          trace: { traceId: "private" },
          timestamp: "private",
        },
        meta: { user: { email: "private" }, page: { url: "private" } },
      },
      resolveFaroPolicy(options),
      true,
    );
    expect(result?.payload.values).toEqual({ lcp: 2500, cls: 0.05 });
    expect(JSON.stringify(result)).not.toContain("private");
    expect(result?.meta.app.name).toBe("endless-codex-web");
  });

  it.each(["log", "exception", "trace", "event"])("drops unapproved %s signals", (type) => {
    expect(sanitizeFaroMeasurement({ type }, resolveFaroPolicy(options), true)).toBeNull();
  });

  it("drops invalid measurements and stops emission when consent is revoked", () => {
    const input = { type: "measurement", payload: { type: "web-vitals", values: { lcp: 5 } } };
    const policy = resolveFaroPolicy(options);
    expect(sanitizeFaroMeasurement(input, policy, false)).toBeNull();
    expect(sanitizeFaroMeasurement(input, null, true)).toBeNull();
    expect(
      sanitizeFaroMeasurement({ ...input, payload: { type: "unknown" } }, policy, true),
    ).toBeNull();
  });
});

describe("public Faro build configuration", () => {
  const config = { VITE_FARO_ENABLED: "true", VITE_FARO_URL: options.url, MODE: "development" };

  it("defaults environment from Vite mode", () => {
    expect(resolveFaroBuildPolicy(config, true, "web")?.app.environment).toBe("development");
  });

  it("supports an explicit staging build environment", () => {
    expect(
      resolveFaroBuildPolicy({ ...config, VITE_FARO_ENVIRONMENT: "staging" }, true, "web")?.app
        .environment,
    ).toBe("staging");
  });

  it("rejects invalid environment and missing permission", () => {
    expect(
      resolveFaroBuildPolicy({ ...config, VITE_FARO_ENVIRONMENT: "private" }, true, "web"),
    ).toBeNull();
    expect(resolveFaroBuildPolicy(config, false, "web")).toBeNull();
    expect(resolveFaroBuildPolicy(config, true, "desktop")).toBeNull();
  });
});
