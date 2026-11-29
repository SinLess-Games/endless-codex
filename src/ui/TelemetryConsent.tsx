import { useState } from "react";
import { Button } from "@/components/ui/button";
import { isTauri } from "@tauri-apps/api/core";
import { createFaroConsentController } from "@/lib/observability/faro-consent";
import { resolveFaroBuildPolicy } from "@/lib/observability/faro-config";
import { createFaroSdkStarter } from "@/lib/observability/faro-sdk";

// One controller for the page, not one per React mount or StrictMode effect.
const platform = isTauri() ? "desktop" : "web";
const config = import.meta.env;
const available = resolveFaroBuildPolicy(config, true, platform) !== null;
const controller = createFaroConsentController(config, platform, createFaroSdkStarter());

if (import.meta.hot) import.meta.hot.dispose(() => controller.dispose());

type ConsentState = "off" | "on" | "withdrawn" | "unavailable";
// The dialog may unmount and remount; withdrawal must remain in effect for
// the same document. This is in-memory only, never local or session storage.
let pageConsentState: ConsentState = "off";

export function TelemetryConsent() {
  const [state, updateState] = useState<ConsentState>(pageConsentState);
  function setState(next: ConsentState) {
    pageConsentState = next;
    updateState(next);
  }

  if (!available) return null;

  return (
    <section aria-labelledby="telemetry-consent-title" className="telemetry-consent">
      <h2 id="telemetry-consent-title">Optional performance analytics</h2>
      <p>
        If you opt in, Endless Codex shares limited page performance measurements with Grafana
        Cloud. This does not include your conversations, game content, account details, or browser
        activity history. A random temporary identifier groups measurements from this page only; it
        is not saved or linked to your account. Your browser connects directly to Grafana, which
        receives network metadata such as your IP address. Your choice applies only to this page
        load.
      </p>
      <Button
        variant="outline"
        type="button"
        aria-pressed={state === "on"}
        disabled={state === "withdrawn" || state === "unavailable"}
        onClick={() => {
          if (state === "on") {
            controller.setConsent(false);
            setState("withdrawn");
          } else {
            setState(controller.setConsent(true) ? "on" : "unavailable");
          }
        }}
      >
        {state === "on" ? "Stop sharing performance analytics" : "Allow performance analytics"}
      </Button>
      <p role="status">
        {state === "on"
          ? "Sharing is allowed for this page. You can stop at any time."
          : state === "withdrawn"
            ? "Sharing stopped. Reload the page if you want to opt in again."
            : state === "unavailable"
              ? "Performance analytics could not start. Sharing is off."
              : "Sharing is off. The application works without analytics."}
      </p>
    </section>
  );
}
