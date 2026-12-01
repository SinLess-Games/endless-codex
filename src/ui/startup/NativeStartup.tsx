import { useEffect, useMemo, useState, useSyncExternalStore, type ComponentType } from "react";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DesignSurface } from "@/ui/design/DesignSurface";
import { isFeatureEnabled, type FeatureFlagState } from "@/shared/schemas/feature-flags";
import { createStartupLoader } from "./startup-model";
import "./startup.css";

type Loader = () => Promise<{ default: ComponentType }>;
const motionQuery = "(prefers-reduced-motion: reduce), (forced-colors: active)";
function subscribeMotion(callback: () => void) {
  const media = window.matchMedia(motionQuery);
  media.addEventListener("change", callback);
  return () => media.removeEventListener("change", callback);
}
function reducedMotion() {
  return window.matchMedia(motionQuery).matches;
}

export function NativeStartup({
  load,
  native = true,
  flags = [],
  timeoutMs = 15_000,
}: {
  load: Loader;
  native?: boolean;
  flags?: readonly FeatureFlagState[];
  timeoutMs?: number;
}) {
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "ready"; App: ComponentType } | { kind: "error" }
  >({ kind: "loading" });
  const [skip, setSkip] = useState(false);
  const reduce = useSyncExternalStore(subscribeMotion, reducedMotion, () => true);
  const animated =
    native &&
    !skip &&
    !reduce &&
    state.kind === "loading" &&
    isFeatureEnabled(flags.find((flag) => flag.key === "nativeStartupAnimation") ?? null, true);
  const [attempt, setAttempt] = useState(0);
  const initialize = useMemo(() => createStartupLoader(load, timeoutMs), [load, timeoutMs]);
  useEffect(() => {
    let active = true;
    initialize().then(
      (module) => {
        if (active) setState({ kind: "ready", App: module.default });
      },
      () => {
        if (active) setState({ kind: "error" });
      },
    );
    return () => {
      active = false;
    };
  }, [initialize, attempt]);
  if (state.kind === "ready") {
    const App = state.App;
    return <App />;
  }
  return (
    <DesignSurface surface="cinematic" reducedMotion={!animated} className="native-startup">
      <main
        className="grid justify-items-center gap-4 px-4 text-center"
        aria-busy={state.kind === "loading"}
      >
        <div aria-hidden="true" className="startup-orbit" data-animated={animated}>
          <BookOpen className="size-12" />
        </div>
        <h1 className="font-heading text-3xl font-semibold">Endless Codex</h1>
        {state.kind === "loading" ? (
          <>
            <p role="status">Loading the application interface…</p>
            {animated && (
              <Button variant="outline" onClick={() => setSkip(true)}>
                Skip animation
              </Button>
            )}
          </>
        ) : (
          <>
            <p role="alert">
              The application interface could not initialize. Retry, or reload if the error
              persists.
            </p>
            <Button
              onClick={() => {
                setState({ kind: "loading" });
                setAttempt((a) => a + 1);
              }}
            >
              Retry initialization
            </Button>
            <Button variant="outline" onClick={() => window.location.reload()}>
              Reload application
            </Button>
          </>
        )}
        <p className="text-sm">Loading does not establish a connection to gameplay services.</p>
      </main>
    </DesignSurface>
  );
}
