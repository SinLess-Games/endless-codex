import {
  BaseTransport,
  initializeFaro,
  InternalLoggerLevel,
  TransportItemType,
  WebVitalsInstrumentation,
  type TransportItem,
} from "@grafana/faro-web-sdk";
import { createFaroTransport } from "@/lib/observability/faro-transport";
import { sanitizeFaroMeasurement, type FaroPolicy } from "@/lib/observability/faro-policy";

/**
 * Faro 2.15 Web Vitals observers do not expose a teardown API. Use at most
 * one SDK initialization per page; never resume a withdrawn measurement window.
 */
export function createFaroSdkStarter() {
  let initialized = false;

  return (policy: FaroPolicy): (() => void) => {
    if (initialized)
      throw new Error("Reload required before sharing performance measurements again");
    initialized = true;
    const delivery = createFaroTransport(policy);

    class ConsentTransport extends BaseTransport {
      readonly name = "endless-codex:consent-transport";
      readonly version = policy.app.version;

      override isBatched() {
        return false;
      }

      override send(items: TransportItem | TransportItem[]) {
        for (const item of Array.isArray(items) ? items : [items]) void delivery.transmit(item);
      }
    }

    try {
      const sdk = initializeFaro({
        app: policy.app,
        isolate: true,
        preventGlobalExposure: true,
        internalLoggerLevel: InternalLoggerLevel.OFF,
        metas: [],
        transports: [new ConsentTransport()],
        instrumentations: [new WebVitalsInstrumentation()],
        batching: { enabled: false },
        sessionTracking: { enabled: false, persistent: false },
        trackGeolocation: false,
        trackResources: false,
        experimental: { trackNavigation: false },
        webVitalsInstrumentation: { reportAllChanges: false, trackAttributionSources: false },
        beforeSend(item) {
          const safe = sanitizeFaroMeasurement(item, policy, delivery.isActive());
          return safe ? { type: TransportItemType.MEASUREMENT, ...safe } : null;
        },
      });
      if (!sdk) throw new Error("Performance monitoring unavailable");
      return () => {
        delivery.stop();
        sdk.pause();
      };
    } catch (error) {
      delivery.stop();
      throw error;
    }
  };
}
