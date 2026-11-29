import { describe, expect, it, vi } from "vitest";
import { createFaroConsentController } from "@/lib/observability/faro-consent";

const config = {
  VITE_FARO_ENABLED: "true",
  VITE_FARO_URL: "https://faro-collector-example.grafana.net/collect/public-app-id",
  MODE: "test",
};

describe("Faro consent lifecycle", () => {
  it("never starts before explicit consent and shuts down on revocation", () => {
    const stop = vi.fn();
    const start = vi.fn(() => stop);
    const controller = createFaroConsentController(config, "web", start);
    expect(controller.isActive()).toBe(false);
    expect(start).not.toHaveBeenCalled();
    expect(controller.setConsent(true)).toBe(true);
    expect(controller.setConsent(true)).toBe(true);
    expect(start).toHaveBeenCalledTimes(1);
    expect(controller.setConsent(false)).toBe(false);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(controller.isActive()).toBe(false);
    expect(controller.setConsent(true)).toBe(true);
    expect(start).toHaveBeenCalledTimes(2);
    controller.dispose();
    expect(stop).toHaveBeenCalledTimes(2);
  });

  it("does not initialize on desktop or when configuration is disabled", () => {
    const start = vi.fn(() => vi.fn());
    expect(createFaroConsentController(config, "desktop", start).setConsent(true)).toBe(false);
    expect(
      createFaroConsentController(
        { ...config, VITE_FARO_ENABLED: "false" },
        "web",
        start,
      ).setConsent(true),
    ).toBe(false);
    expect(start).not.toHaveBeenCalled();
  });

  it("fails closed when SDK initialization throws", () => {
    const start = vi.fn((): (() => void) => {
      throw new Error("collector unavailable");
    });
    const controller = createFaroConsentController(config, "web", start);
    expect(controller.setConsent(true)).toBe(false);
    expect(controller.isActive()).toBe(false);
    expect(controller.setConsent(false)).toBe(false);
  });
});
