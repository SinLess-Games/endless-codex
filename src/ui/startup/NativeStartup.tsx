import { useEffect, useState, type ComponentType } from "react";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DesignSurface } from "@/ui/design/DesignSurface";
import "./startup.css";

type Loader = () => Promise<{ default: ComponentType }>;
export function NativeStartup({ load, native = true }: { load: Loader; native?: boolean }) {
  const [state, setState] = useState<
    { kind: "loading" } | { kind: "ready"; App: ComponentType } | { kind: "error" }
  >({ kind: "loading" });
  const [skip, setSkip] = useState(
    () => !native || window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    load().then(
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
  }, [load, attempt]);
  if (state.kind === "ready") {
    const App = state.App;
    return <App />;
  }
  return (
    <DesignSurface surface="cinematic" reducedMotion={skip} className="native-startup">
      <main className="grid justify-items-center gap-4 px-4 text-center">
        {!skip && (
          <div aria-hidden="true" className="startup-orbit">
            <BookOpen className="size-12" />
          </div>
        )}
        <h1 className="font-heading text-3xl font-semibold">Endless Codex</h1>
        {state.kind === "loading" ? (
          <>
            <p role="status">Loading the application interface…</p>
            {!skip && (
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
