import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input, Label } from "@/components/ui/input";
import { DesignSurface } from "@/ui/design/DesignSurface";
import {
  featureFlagLabels,
  type FeatureFlagKey,
  type FeatureFlagState,
} from "@/shared/schemas/feature-flags";

import {
  applyPreviewFlagChange,
  initialAdminFlags,
  type AdminFlagPreviewState,
} from "./admin-preview-model";

// Isolated fixture only. Never import this from the production app or admin route.
export function FeatureFlagsPreview({
  embedded = false,
  state,
  onChange,
}: {
  embedded?: boolean;
  state?: AdminFlagPreviewState;
  onChange?: (next: AdminFlagPreviewState) => void;
} = {}) {
  const Container = embedded ? "div" : "main";
  const Heading = embedded ? "h2" : "h1";
  const [local, setLocal] = useState(() => initialAdminFlags());
  const current = state ?? local;
  const { flags } = current;
  const [pending, setPending] = useState<FeatureFlagState | null>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [query, setQuery] = useState("");
  const switches = useRef(new Map<FeatureFlagKey, HTMLButtonElement>());
  function closeConfirmation(key: FeatureFlagKey) {
    setPending(null);
    setReason("");
    switches.current.get(key)?.focus();
  }
  function request(key: FeatureFlagKey) {
    const state = flags.find((flag) => flag.key === key);
    if (state) {
      setPending(state);
      setReason("");
      setMessage("");
    }
  }
  function apply(at: number) {
    if (!pending) return;
    const next = applyPreviewFlagChange(
      current,
      {
        key: pending.key,
        enabled: !pending.enabled,
        expectedRevision: pending.revision,
        reason,
      },
      at,
    );
    if (!next) {
      setMessage(
        "Preview change rejected: stale revision, invalid reason or audit capacity reached.",
      );
      closeConfirmation(pending.key);
      return;
    }
    if (onChange) onChange(next);
    else setLocal(next);
    setMessage(featureFlagLabels[pending.key] + " updated in preview only.");
    closeConfirmation(pending.key);
  }
  return (
    <DesignSurface
      surface="professional"
      className={embedded ? "min-w-0" : "min-h-screen bg-background text-foreground p-4 sm:p-8"}
    >
      <Container className="mx-auto max-w-5xl space-y-6">
        <header className="space-y-2">
          <p className="text-sm text-muted-foreground">Administration / Release controls</p>
          <Heading className="font-heading text-3xl font-semibold">Feature flags</Heading>
          <p className="text-muted-foreground">
            Local simulation only. These controls affect only this local simulation, not the
            production application, accounts or any database. All unreleased features default to
            off.
          </p>
          {embedded && (
            <p className="text-sm">
              The console-entry switch is simulated here; the outer preview entry gate remains fixed
              for this visit so release controls cannot lock themselves out.
            </p>
          )}
        </header>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-lg border bg-card p-4">
            <p className="text-sm text-muted-foreground">Registered flags</p>
            <p className="text-2xl font-semibold">{flags.length}</p>
          </div>
          <div className="rounded-lg border bg-card p-4">
            <p className="text-sm text-muted-foreground">Enabled in preview</p>
            <p className="text-2xl font-semibold">{flags.filter((flag) => flag.enabled).length}</p>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="flag-search">Filter feature flags</Label>
          <Input
            id="flag-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="divide-y rounded-lg border bg-card">
          {flags
            .filter(
              (flag) =>
                flag.key === pending?.key ||
                (featureFlagLabels[flag.key] + " " + flag.key)
                  .toLowerCase()
                  .includes(query.toLowerCase()),
            )
            .map((flag) => (
              <div key={flag.key} className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0">
                  <p className="font-medium">{featureFlagLabels[flag.key]}</p>
                  <p className="break-all text-sm text-muted-foreground">
                    {flag.key} · Revision {flag.revision}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-sm">{flag.enabled ? "Enabled" : "Disabled"}</span>
                  <Switch
                    aria-label={featureFlagLabels[flag.key]}
                    checked={flag.enabled}
                    ref={(element) => {
                      if (element) switches.current.set(flag.key, element);
                      else switches.current.delete(flag.key);
                    }}
                    onCheckedChange={() => request(flag.key)}
                  />
                </div>
                {pending?.key === flag.key && (
                  <section
                    aria-labelledby="confirm-flag"
                    className="w-full space-y-3 rounded-lg border bg-background p-4"
                  >
                    <h2 id="confirm-flag" className="font-semibold">
                      Confirm {pending.enabled ? "disable" : "enable"}:{" "}
                      {featureFlagLabels[pending.key]}
                    </h2>
                    <Label htmlFor="flag-reason">Reason for change</Label>
                    <Input
                      id="flag-reason"
                      maxLength={500}
                      value={reason}
                      onChange={(event) => setReason(event.target.value)}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button disabled={!reason.trim()} onClick={() => apply(Date.now())}>
                        Confirm preview change
                      </Button>
                      <Button variant="outline" onClick={() => closeConfirmation(pending.key)}>
                        Cancel
                      </Button>
                    </div>
                  </section>
                )}
              </div>
            ))}
        </div>
        <p role="status">{message}</p>
      </Container>
    </DesignSurface>
  );
}
