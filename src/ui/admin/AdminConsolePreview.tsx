import { useState, useRef, useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { clearPrivateCache } from "@/ui/data/private-cache";
import { privateResourceKey } from "@/ui/data/resource-model";
import {
  isFeatureEnabled,
  featureFlagLabels,
  type FeatureFlagState,
} from "@/shared/schemas/feature-flags";
import { DataTable, type TableColumn } from "@/components/ui/table";
import { Pagination } from "@/components/ui/pagination";
import { AdminSectionPreview } from "./AdminSectionPreview";
import {
  adminSectionEnabled,
  adminSectionFlags,
  type AdminFlagPreviewState,
  initialAdminFlags,
  type OptionalAdminSection,
  type PreviewAudit,
} from "./admin-preview-model";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DesignSurface } from "@/ui/design/DesignSurface";
import { FeatureFlagsPreview } from "./FeatureFlagsPreview";

const sections = {
  overview: [
    "Overview",
    "Operational summary, pending actions and service state. No live measurements are available.",
  ],
  users: [
    "Users",
    "Account search, identity and suspension review require authorized user services.",
  ],
  billing: [
    "Billing",
    "Transactions, subscriptions, refunds and reconciliation are not connected.",
  ],
  ai: [
    "AI usage and routing",
    "Provider health, routing, costs and usage require authorized metrics.",
  ],
  credits: [
    "Credits and cosmetics",
    "Balances, grants, entitlements and transaction ledgers are unavailable.",
  ],
  systems: [
    "Game systems",
    "Source provenance, license review and supported rulesets require verified content.",
  ],
  moderation: [
    "Moderation",
    "Reports, case history and appeals require restricted authorized data.",
  ],
  support: [
    "Support",
    "Tickets, private contact information and escalation require a support service.",
  ],
  feedback: ["Feedback", "Feature requests and issue synchronization are not connected."],
  announcements: [
    "Announcements",
    "Draft and publishing permissions will be enforced by the server. No live publishing action exists.",
  ],
  flags: ["Feature flags", "Local flag simulation only."],
  health: [
    "Health and Grafana",
    "No production health, uptime, Grafana metrics or credentials are shown.",
  ],
  audit: [
    "Audit history",
    "Actor identity, revision, reason and timestamp require protected audit access.",
  ],
  configuration: [
    "Configuration",
    "No live secrets, infrastructure controls or environment mutations are available.",
  ],
} as const;
type Section = keyof typeof sections;
const roles = [
  "Super Administrator",
  "Administrator",
  "Developer",
  "Moderator",
  "Support Agent",
  "Financial Administrator",
  "Content Manager",
  "Analyst",
] as const;

const auditColumns: readonly TableColumn<PreviewAudit>[] = [
  { id: "key", heading: "Release control", render: (row) => featureFlagLabels[row.key] },
  { id: "enabled", heading: "Result", render: (row) => (row.enabled ? "Enabled" : "Disabled") },
  { id: "revision", heading: "Revision", numeric: true, render: (row) => row.revision },
  {
    id: "reason",
    heading: "Reason",
    render: (row) => <span className="break-words">{row.reason}</span>,
  },
  { id: "at", heading: "Time (local)", render: (row) => new Date(row.at).toLocaleString("en-US") },
];
function AuditPreview({ audit }: { audit: readonly PreviewAudit[] }) {
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const rows = [...audit]
    .reverse()
    .filter((row) =>
      (featureFlagLabels[row.key] + " " + row.reason)
        .toLowerCase()
        .includes(filter.trim().toLowerCase()),
    );
  const count = Math.max(1, Math.ceil(rows.length / 5));
  const current = Math.min(page, count);
  return (
    <div className="grid min-w-0 gap-3">
      <p>
        Session-local simulated flag changes only. No actor identity or durable audit service.
        Newest first; reload resets this history.
      </p>
      <label className="grid gap-1">
        Filter preview audit
        <Input
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setPage(1);
          }}
        />
      </label>
      <DataTable
        caption="Preview flag change history"
        columns={auditColumns}
        rows={rows.slice((current - 1) * 5, current * 5)}
        rowKey={(row) => row.key + "-" + row.revision}
        emptyMessage="No matching simulated flag changes."
      />
      <Pagination page={current} pageCount={count} onPageChange={setPage} label="Audit pages" />
    </div>
  );
}

export function AdminConsolePreview({ flags = [] }: { flags?: readonly FeatureFlagState[] }) {
  if (!isFeatureEnabled(flags.find((flag) => flag.key === "adminConsole") ?? null, true)) {
    return (
      <main className="p-4">
        <h1>Administration console is disabled in this preview.</h1>
      </main>
    );
  }
  return <AdminConsole seed={flags} />;
}

function AdminConsole({ seed }: { seed: readonly FeatureFlagState[] }) {
  const [releaseState, setReleaseState] = useState(() => initialAdminFlags(seed));
  const [client] = useState(() => new QueryClient());
  const [scope, setScope] = useState(() => ({
    accountId: crypto.randomUUID(),
    sessionEpoch: crypto.randomUUID(),
    campaignId: null,
  }));
  const [resetting, setResetting] = useState(false);
  const [cacheNotice, setCacheNotice] = useState("");
  useEffect(() => () => client.clear(), [client]);
  const heading = useRef<HTMLHeadingElement>(null);
  async function resetCache() {
    setResetting(true);
    setCacheNotice("");
    await clearPrivateCache(client);
    setScope((current) => ({ ...current, sessionEpoch: crypto.randomUUID() }));
    setResetting(false);
    setCacheNotice("Preview read cache cleared. New simulated session scope.");
  }
  function changeFlags(next: AdminFlagPreviewState) {
    for (const section of Object.keys(adminSectionFlags) as OptionalAdminSection[]) {
      if (!adminSectionEnabled(section, next.flags)) {
        client.removeQueries({
          queryKey: privateResourceKey(scope, "admin-" + section),
          exact: true,
        });
      }
    }
    setReleaseState(next);
  }
  const [active, setActive] = useState<Section>("overview");
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [scheme, setScheme] = useState<"light" | "dark">("dark");
  const [role, setRole] = useState<(typeof roles)[number]>(roles[0]);
  const enabled = adminSectionEnabled(active, releaseState.flags);
  const matches = (Object.keys(sections) as Section[]).filter((key) =>
    sections[key].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <QueryClientProvider client={client}>
      <DesignSurface
        surface="professional"
        scheme={scheme}
        className="min-h-screen bg-background text-foreground p-4 sm:p-6"
      >
        <main className="mx-auto grid max-w-7xl gap-4">
          <header className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm">Endless Codex · Local simulation</p>
              <h1 className="font-heading text-2xl font-semibold">Administration console</h1>
            </div>
            <Button
              variant="outline"
              onClick={() => setScheme(scheme === "dark" ? "light" : "dark")}
            >
              Switch to {scheme === "dark" ? "light" : "dark"} mode
            </Button>
          </header>
          <p className="rounded-md border bg-card p-3">
            No authenticated administrator, production records or privileged operations. Role
            selection is a design reference only and does not grant permissions.
          </p>
          <div className="grid min-w-0 gap-4 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)]">
            <aside className="min-w-0 rounded-lg border bg-card p-3">
              <Button
                variant="outline"
                aria-expanded={!collapsed}
                aria-controls="admin-preview-nav"
                onClick={() => setCollapsed(!collapsed)}
              >
                {collapsed ? "Show sections" : "Hide sections"}
              </Button>
              {!collapsed && (
                <nav
                  id="admin-preview-nav"
                  aria-label="Administration sections"
                  className="mt-3 grid gap-2"
                >
                  <label className="grid gap-1">
                    Search admin sections
                    <Input value={query} onChange={(e) => setQuery(e.target.value)} />
                  </label>
                  {matches.map((key) => (
                    <Button
                      key={key}
                      aria-current={active === key ? "page" : undefined}
                      variant={active === key ? "secondary" : "ghost"}
                      className="justify-start whitespace-normal"
                      onClick={() => {
                        setActive(key);
                        requestAnimationFrame(() => heading.current?.focus());
                      }}
                    >
                      {sections[key][0]}
                      {!adminSectionEnabled(key, releaseState.flags) && (
                        <span className="text-xs text-muted-foreground"> · Off</span>
                      )}
                    </Button>
                  ))}
                  {!matches.length && <p>No matching sections.</p>}
                </nav>
              )}
            </aside>
            <section
              className="min-w-0 grid content-start gap-3 rounded-lg border bg-card p-4"
              aria-label="Administration workspace"
            >
              <h2 ref={heading} tabIndex={-1} className="font-heading text-xl font-semibold">
                {sections[active][0]}
              </h2>
              <p>{sections[active][1]}</p>
              {active === "overview" && (
                <>
                  <label className="grid gap-1">
                    Fixed role reference
                    <select
                      className="min-h-11 rounded-md border bg-background p-2"
                      value={role}
                      onChange={(e) => setRole(e.target.value as typeof role)}
                    >
                      {roles.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </label>
                  <p>
                    Effective permissions: none. The proposed server role matrix remains unapproved.
                  </p>
                  <section
                    className="grid gap-2 rounded border p-3"
                    aria-label="Release control summary"
                  >
                    <h3 className="font-semibold">Local release control summary</h3>
                    <p>
                      {releaseState.flags.filter((flag) => flag.enabled).length} enabled of{" "}
                      {releaseState.flags.length} registered in this simulation
                    </p>
                    <meter
                      className="w-full"
                      aria-label="Enabled preview flags"
                      min={0}
                      max={releaseState.flags.length}
                      value={releaseState.flags.filter((flag) => flag.enabled).length}
                    />
                    <p>
                      Production health, usage and cost charts require authorized data. No invented
                      measurements.
                    </p>
                  </section>
                  <Button variant="outline" disabled={resetting} onClick={() => void resetCache()}>
                    {resetting ? "Clearing preview cache…" : "Clear preview read cache"}
                  </Button>
                  <p role="status">{cacheNotice}</p>
                  <p>
                    Local checklist cache only. Five-minute inactive retention, immediately stale,
                    isolated by simulated session. No cache of authorization or live flag decisions.
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {["Active users", "AI cost", "Service availability", "Open support cases"].map(
                      (label) => (
                        <div key={label} className="rounded border p-3">
                          <h3>{label}</h3>
                          <strong>Unavailable</strong>
                        </div>
                      ),
                    )}
                  </div>
                </>
              )}
              {active === "flags" ? (
                <FeatureFlagsPreview embedded state={releaseState} onChange={changeFlags} />
              ) : active === "audit" ? (
                <AuditPreview audit={releaseState.audit} />
              ) : active !== "overview" ? (
                !enabled ? (
                  <p role="status">This administration module is disabled by its release flag.</p>
                ) : (
                  !resetting && (
                    <AdminSectionPreview
                      key={active + scope.sessionEpoch}
                      section={active as OptionalAdminSection}
                      scope={scope}
                    />
                  )
                )
              ) : null}
            </section>
          </div>
        </main>
      </DesignSurface>
    </QueryClientProvider>
  );
}
