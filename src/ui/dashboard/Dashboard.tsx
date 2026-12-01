import { useRef } from "react";
import {
  BookOpen,
  Compass,
  Users,
  ScrollText,
  LayoutDashboard,
  Settings,
  Megaphone,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { EmptyState } from "@/components/ui/empty-state";
import { playerHref, workspaces, type PlayerRoute, type Workspace } from "@/ui/shell/shell-model";
import { guideSteps } from "./onboarding-model";
import type { OnboardingController } from "./use-onboarding";
import "./dashboard.css";

// No server queries are made in the preview. A future authorized adapter can
// supply these states without pretending that a missing service has zero records.
export type DashboardResourceState = "unavailable" | "loading" | "error" | "empty";
export function ResourceState({
  state,
  empty,
  description,
  onRetry,
}: {
  state: DashboardResourceState;
  empty: string;
  description: string;
  onRetry?: () => void;
}) {
  if (state === "loading")
    return (
      <div role="status" aria-busy="true">
        <Progress label="Loading" />
      </div>
    );
  if (state === "error")
    return (
      <div className="grid gap-2">
        <p role="alert">Information could not be loaded.</p>
        {onRetry && (
          <Button variant="outline" onClick={onRetry}>
            Retry
          </Button>
        )}
      </div>
    );
  return (
    <EmptyState
      heading={state === "empty" ? empty : "Not connected"}
      description={state === "empty" ? "Nothing to display yet." : description}
    />
  );
}
type GuideProps = {
  guide: OnboardingController;
  onNavigate: (route: PlayerRoute) => void;
  onPalette: () => void;
};
export function GuideSettings({
  guide,
  onNavigate,
  onboardingEnabled = false,
  hintsEnabled = false,
}: Pick<GuideProps, "guide" | "onNavigate"> & {
  onboardingEnabled?: boolean;
  hintsEnabled?: boolean;
}) {
  return (
    <section className="shell-panel grid gap-3" aria-labelledby="guide-settings-heading">
      <h2 id="guide-settings-heading" className="shell-section-title">
        Onboarding and hints
      </h2>
      <p>
        Replay the optional orientation or change whether dashboard tips are visible. Your progress
        is local to this device.
      </p>
      {hintsEnabled && (
        <label className="flex items-center gap-3 min-h-11">
          <input
            type="checkbox"
            className="size-5 accent-primary"
            checked={guide.preferences.hints}
            onChange={() => guide.dispatch("toggleHints")}
          />{" "}
          Show contextual hints
        </label>
      )}
      {onboardingEnabled && (
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              guide.dispatch("start");
              onNavigate("dashboard");
            }}
          >
            {guide.preferences.status === "completed"
              ? "Replay onboarding"
              : guide.preferences.status === "new"
                ? "Start onboarding"
                : "Resume onboarding"}
          </Button>
          {guide.preferences.status !== "new" && (
            <Button
              variant="outline"
              onClick={() => {
                guide.dispatch("restart");
                onNavigate("dashboard");
              }}
            >
              Restart onboarding
            </Button>
          )}
        </div>
      )}
      {!onboardingEnabled && <p>Player onboarding is disabled in this preview.</p>}
      {!hintsEnabled && <p>Dashboard contextual hints are disabled in this preview.</p>}
      {guide.warning && <p role="status">{guide.warning}</p>}
    </section>
  );
}
function Orientation({ guide, onNavigate, onPalette }: GuideProps) {
  const { preferences: pref, dispatch } = guide;
  const heading = useRef<HTMLHeadingElement>(null);
  const step = guideSteps[pref.step];
  function move(action: Parameters<typeof dispatch>[0]) {
    dispatch(action);
    requestAnimationFrame(() =>
      (heading.current ?? document.getElementById("dashboard-welcome"))?.focus(),
    );
  }
  if (pref.status === "skipped" || pref.status === "completed") return null;
  return (
    <section className="shell-panel dashboard-guide" aria-labelledby="orientation-heading">
      <div className="flex items-center gap-2">
        <Sparkles aria-hidden="true" className="size-5 shrink-0" />
        <h2 ref={heading} tabIndex={-1} id="orientation-heading" className="shell-section-title">
          {pref.status === "new" ? "Your first steps" : step.title}
        </h2>
      </div>
      {pref.status === "new" ? (
        <>
          <p>
            Take an optional tour of the interface. You can skip it or return at any time from
            Settings.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => move("start")}>Start onboarding</Button>
            <Button variant="outline" onClick={() => move("skip")}>
              Skip onboarding
            </Button>
          </div>
        </>
      ) : (
        <>
          <Progress
            label={"Onboarding step " + (pref.step + 1) + " of " + guideSteps.length}
            value={pref.step + 1}
            max={guideSteps.length}
          />
          <p>{step.description}</p>
          <div className="flex flex-wrap gap-2">
            {step.id === "appearance" && (
              <Button variant="outline" onClick={() => onNavigate("settings")}>
                Open appearance settings
              </Button>
            )}
            {step.id === "navigation" && (
              <Button variant="outline" onClick={onPalette}>
                Try command palette
              </Button>
            )}
            {step.id === "workspace" && (
              <Button variant="outline" onClick={() => onNavigate("story")}>
                Explore workspace
              </Button>
            )}
            {step.id === "systems" && (
              <Button variant="outline" onClick={() => onNavigate("codex")}>
                Explore Codex
              </Button>
            )}
            {step.id === "adventure" && (
              <>
                <Button variant="outline" onClick={() => onNavigate("campaigns")}>
                  View campaigns
                </Button>
                <Button variant="outline" onClick={() => onNavigate("characters")}>
                  View characters
                </Button>
              </>
            )}
          </div>
          <div className="dashboard-guide-actions">
            <Button variant="outline" disabled={pref.step === 0} onClick={() => move("back")}>
              Back
            </Button>
            <Button onClick={() => move("next")}>
              {pref.step === guideSteps.length - 1 ? "Finish onboarding" : "Next step"}
            </Button>
            <Button variant="ghost" onClick={() => move("skip")}>
              Skip onboarding
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
const actions = [
  {
    route: "campaigns",
    name: "Campaigns",
    description: "Explore the campaign library",
    icon: Compass,
  },
  {
    route: "characters",
    name: "Characters",
    description: "Explore the character roster",
    icon: Users,
  },
  { route: "codex", name: "Codex", description: "Explore planned system support", icon: BookOpen },
  {
    route: "story",
    name: "Workspaces",
    description: "Arrange your gameplay panels",
    icon: LayoutDashboard,
  },
  {
    route: "settings",
    name: "Settings",
    description: "Personalize your experience",
    icon: Settings,
  },
] as const;
export function Dashboard({
  guide,
  onNavigate,
  onPalette,
  workspace,
  layoutName,
  state = "unavailable",
  onRetry,
  onboardingEnabled = false,
  hintsEnabled = false,
}: GuideProps & {
  onboardingEnabled?: boolean;
  hintsEnabled?: boolean;
  workspace: Workspace;
  layoutName: string;
  state?: DashboardResourceState;
  onRetry?: () => void;
}) {
  return (
    <div className="dashboard-fixed" data-testid="fixed-dashboard">
      <section className="shell-panel dashboard-welcome" aria-labelledby="dashboard-welcome">
        <div>
          <p className="dashboard-eyebrow">Your adventure hub</p>
          <h2 id="dashboard-welcome" tabIndex={-1} className="dashboard-title">
            Welcome, Adventurer
          </h2>
          <p>
            Your next story awaits. This is the local player preview; no account or game session is
            connected.
          </p>
        </div>
        <div className="dashboard-workspace">
          <span>Active workspace</span>
          <strong>{workspaces[workspace].title}</strong>
          <span>Saved layout</span>
          <strong>{layoutName}</strong>
        </div>
      </section>
      {onboardingEnabled && (
        <Orientation guide={guide} onNavigate={onNavigate} onPalette={onPalette} />
      )}
      {guide.warning && <p role="status">{guide.warning}</p>}
      {onboardingEnabled && guide.preferences.status === "completed" && (
        <p role="status">Orientation complete. You can replay it in Settings.</p>
      )}
      <section className="shell-panel dashboard-continue" aria-labelledby="continue-heading">
        <h2 id="continue-heading" className="shell-section-title">
          Continue your adventure
        </h2>
        <ResourceState
          state={state}
          empty="No adventure to resume"
          description="Campaign services are not connected. There is no confirmed adventure to resume."
          onRetry={onRetry}
        />
        <Button variant="outline" asChild tooltip="Open the campaign library preview">
          <a href={playerHref("campaigns")}>
            View campaign library <ArrowRight aria-hidden="true" />
          </a>
        </Button>
      </section>
      <section aria-labelledby="quick-actions-heading" className="dashboard-section">
        <h2 id="quick-actions-heading" className="shell-section-title">
          Quick actions
        </h2>
        <div className="dashboard-actions">
          {actions.map(({ route, name, description, icon: Icon }) => (
            <Button
              key={route}
              asChild
              variant="outline"
              tooltip={description}
              className="dashboard-action"
            >
              <a href={playerHref(route)}>
                <Icon aria-hidden="true" className="size-6 shrink-0" />
                <span className="grid gap-1 text-start">
                  <strong>{name}</strong>
                  <span className="text-sm font-normal">{description}</span>
                </span>
              </a>
            </Button>
          ))}
        </div>
      </section>
      <div className="dashboard-grid">
        <section className="shell-panel dashboard-section" aria-labelledby="campaign-overview">
          <h2 id="campaign-overview" className="shell-section-title">
            Campaign overview
          </h2>
          <ResourceState
            state={state}
            empty="No campaigns yet"
            description="No campaign records are loaded from a service."
            onRetry={onRetry}
          />
        </section>
        <section className="shell-panel dashboard-section" aria-labelledby="character-overview">
          <h2 id="character-overview" className="shell-section-title">
            Character overview
          </h2>
          <ResourceState
            state={state}
            empty="No characters yet"
            description="No character records are loaded from a service."
            onRetry={onRetry}
          />
        </section>
        <section className="shell-panel dashboard-section" aria-labelledby="activity-heading">
          <h2 id="activity-heading" className="shell-section-title flex items-center gap-2">
            <ScrollText aria-hidden="true" className="size-5" />
            Recent activity
          </h2>
          <ResourceState
            state={state}
            empty="No recent activity"
            description="Activity history is not connected."
            onRetry={onRetry}
          />
        </section>
        <section className="shell-panel dashboard-section" aria-labelledby="updates-heading">
          <h2 id="updates-heading" className="shell-section-title flex items-center gap-2">
            <Megaphone aria-hidden="true" className="size-5" />
            Announcements and events
          </h2>
          <p>
            Live announcements and seasonal events are not connected. No active event or reward is
            being advertised.
          </p>
          <p className="text-sm">
            Development update: the local workspace, theme and onboarding interfaces are available
            for review.
          </p>
        </section>
      </div>
      {hintsEnabled && guide.preferences.hints && (
        <aside className="shell-panel dashboard-hint" aria-label="Dashboard tip">
          <p>
            <strong>Tip:</strong> Use Commands to search registered destinations and panel actions.
            Hover or focus a button to see its hint.
          </p>
          <Button variant="outline" onClick={() => guide.dispatch("toggleHints")}>
            Hide dashboard tips
          </Button>
        </aside>
      )}
    </div>
  );
}
