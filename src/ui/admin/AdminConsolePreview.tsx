import { useState } from "react";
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

export function AdminConsolePreview() {
  const [active, setActive] = useState<Section>("overview");
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [scheme, setScheme] = useState<"light" | "dark">("dark");
  const [role, setRole] = useState<(typeof roles)[number]>(roles[0]);
  const matches = (Object.keys(sections) as Section[]).filter((key) =>
    sections[key].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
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
          <Button variant="outline" onClick={() => setScheme(scheme === "dark" ? "light" : "dark")}>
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
                    onClick={() => setActive(key)}
                  >
                    {sections[key][0]}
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
            <h2 className="font-heading text-xl font-semibold">{sections[active][0]}</h2>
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
              <FeatureFlagsPreview embedded />
            ) : (
              active !== "overview" && (
                <div className="rounded-md border border-dashed p-4">
                  <p>No authorized data source.</p>
                  <p>Read and write operations are disabled.</p>
                </div>
              )
            )}
          </section>
        </div>
      </main>
    </DesignSurface>
  );
}
