import { useQuery } from "@tanstack/react-query";
import { trpc } from "@/ui/lib/trpc";
import { Button } from "@/components/ui/button";

export function ApiDiagnostic() {
  const ping = useQuery(trpc.system.ping.queryOptions(undefined, { enabled: false, retry: false }));
  const version = useQuery(
    trpc.system.version.queryOptions(undefined, { enabled: false, retry: false }),
  );
  const checking = ping.isFetching || version.isFetching;
  const failed = ping.isError || version.isError;

  return (
    <section
      aria-labelledby="connection-heading"
      className="space-y-3 rounded-xl border bg-card p-5 text-card-foreground"
    >
      <h2 id="connection-heading" className="font-heading text-xl font-semibold">
        API connection
      </h2>
      <p className="text-sm text-muted-foreground">
        Check this client's connection to the system API. This does not verify every service or
        global uptime.
      </p>
      <Button
        type="button"
        disabled={checking}
        onClick={() => {
          void Promise.all([ping.refetch(), version.refetch()]);
        }}
      >
        {checking ? "Checking API…" : "Check API connection"}
      </Button>
      <p
        aria-live="polite"
        data-testid="api-connection"
        className="break-words text-sm text-muted-foreground"
      >
        {checking
          ? "Checking connection…"
          : failed
            ? "API unavailable. Try again."
            : ping.data && version.data
              ? `Connected: ${version.data.apiVersion}, server ${version.data.applicationVersion}, minimum client ${version.data.minimumClientVersion}`
              : "API connection not checked."}
      </p>
    </section>
  );
}
