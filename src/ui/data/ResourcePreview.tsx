import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  resourceStart,
  resourceFail,
  resourceCancel,
  resourceReady,
  previousData,
  type ResourceState,
} from "./resource-model";
import { formatDate } from "@/ui/i18n/locale";
export function ResourcePreview() {
  const [state, setState] = useState<ResourceState<string>>({ kind: "idle" });
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  function start() {
    pending.current?.abort();
    pending.current = new AbortController();
    setState((current) => resourceStart(current));
  }
  function finish(kind: "success" | "failure" | "cancel") {
    if (!pending.current || pending.current.signal.aborted) return;
    pending.current.abort();
    pending.current = null;
    setState((current) =>
      kind === "success"
        ? resourceReady("Example response", Date.now())
        : kind === "failure"
          ? resourceFail(current, true)
          : resourceCancel(current),
    );
  }
  return (
    <div className="grid gap-2 rounded border p-3">
      <h3 className="font-semibold">Resource lifecycle preview</h3>
      <p>
        Manually simulate typed loading, success, failure and cancellation. No requests are sent, no
        account data is cached.
      </p>
      <p role="status">
        {state.kind === "ready"
          ? "Fixture confirmed " + formatDate(new Date(state.confirmedAt))
          : state.kind === "error"
            ? "Fixture request failed. Retry available."
            : state.kind === "loading"
              ? "Fixture request pending."
              : state.kind === "cancelled"
                ? "Fixture request cancelled."
                : "No fixture request started."}
      </p>
      {previousData(state) && <p>Last fixture data: {previousData(state)}</p>}
      <div className="flex flex-wrap gap-2">
        <Button onClick={start} disabled={state.kind === "loading"}>
          {state.kind === "error" ? "Retry fixture" : "Start fixture request"}
        </Button>
        {state.kind === "loading" && (
          <>
            <Button variant="outline" onClick={() => finish("success")}>
              Simulate success
            </Button>
            <Button variant="outline" onClick={() => finish("failure")}>
              Simulate failure
            </Button>
            <Button variant="outline" onClick={() => finish("cancel")}>
              Cancel fixture request
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
