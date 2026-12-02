import { createRoot } from "react-dom/client";
import { StrictMode, type ComponentType } from "react";
import { DesignSystemPreview } from "@/ui/design/DesignSystemPreview";
import "@/ui/index.css";
import { PlayerShellPreview } from "@/ui/shell/PlayerShell";
import { ThemeEditor } from "@/ui/themes/ThemeEditor";
import { FeatureFlagsPreview } from "@/ui/admin/FeatureFlagsPreview";

import { AdminConsolePreview } from "@/ui/admin/AdminConsolePreview";
import { adminReleaseKeys } from "@/ui/admin/admin-preview-model";
import { AccountPreview } from "@/ui/account/AccountPreview";
import { accountFeatureKeys } from "@/ui/account/account-preview-model";
import { featureFlagKeys } from "@/shared/schemas/feature-flags";
import { NativeStartup } from "@/ui/startup/NativeStartup";
import { ScriptedDemo } from "@/ui/support/ScriptedDemo";
import { SupportCenterPreview } from "@/ui/support/SupportCenterPreview";
import { supportFlags, demoFlags } from "@/ui/support/support-model";

let startupAttempts = 0;
const loadStartupFixture = () =>
  ++startupAttempts <= 1
    ? Promise.reject(new Error("Fixture initialization failed"))
    : import("./StartupReady");
const loadSlowStartup = () => new Promise<{ default: ComponentType }>(() => {});
const preview = new URLSearchParams(window.location.search).get("preview");
const accountFlags = accountFeatureKeys.map((key) => ({ key, enabled: true, revision: 0 }));
const fixtureFlags = featureFlagKeys.map((key) => ({ key, enabled: true, revision: 0 }));
const shellOnly = fixtureFlags.filter((flag) => flag.key === "playerShell");
const root = document.getElementById("root");
if (!root) throw new Error("Missing preview root");
createRoot(root).render(
  <StrictMode>
    {preview === "startup" ? (
      <NativeStartup load={loadStartupFixture} flags={fixtureFlags} />
    ) : preview === "startup-slow" ? (
      <NativeStartup load={loadSlowStartup} flags={fixtureFlags} timeoutMs={1500} />
    ) : preview === "startup-static" ? (
      <NativeStartup load={loadSlowStartup} timeoutMs={1500} />
    ) : preview === "shell-flags-disabled" ? (
      <PlayerShellPreview themeFlag={null} domainFlags={shellOnly} />
    ) : preview === "shell-entry-disabled" ? (
      <PlayerShellPreview themeFlag={null} />
    ) : preview === "shell-dice-only" ? (
      <PlayerShellPreview
        themeFlag={null}
        domainFlags={fixtureFlags.filter((flag) => ["playerShell", "dice"].includes(flag.key))}
      />
    ) : preview === "admin" ? (
      <AdminConsolePreview
        flags={fixtureFlags.filter((flag) => adminReleaseKeys.some((key) => key === flag.key))}
      />
    ) : preview === "admin-disabled" ? (
      <AdminConsolePreview />
    ) : preview === "admin-minimal" ? (
      <AdminConsolePreview flags={fixtureFlags.filter((flag) => flag.key === "adminConsole")} />
    ) : preview === "account" ? (
      <AccountPreview flags={accountFlags} />
    ) : preview === "account-flags-disabled" ? (
      <AccountPreview />
    ) : preview === "account-profile-only" ? (
      <AccountPreview flags={accountFlags.filter((flag) => flag.key === "publicProfiles")} />
    ) : preview === "support" ? (
      <SupportCenterPreview
        flags={fixtureFlags.filter((flag) => supportFlags.some((key) => key === flag.key))}
      />
    ) : preview === "support-bug-only" ? (
      <SupportCenterPreview flags={fixtureFlags.filter((flag) => flag.key === "bugReports")} />
    ) : preview === "support-disabled" ? (
      <SupportCenterPreview />
    ) : preview === "demo" ? (
      <ScriptedDemo
        flag={{ key: "scriptedDemo", enabled: true, revision: 0 }}
        capabilityAvailable={true}
        flags={fixtureFlags.filter((flag) => demoFlags.some((key) => key === flag.key))}
      />
    ) : preview === "demo-minimal" ? (
      <ScriptedDemo
        flag={{ key: "scriptedDemo", enabled: true, revision: 0 }}
        capabilityAvailable={true}
      />
    ) : preview === "demo-disabled" ? (
      <ScriptedDemo flag={null} capabilityAvailable={false} />
    ) : preview === "shell" ? (
      <PlayerShellPreview
        themeFlag={{ key: "themeEditor", enabled: true, revision: 1 }}
        domainFlags={fixtureFlags}
      />
    ) : preview === "shell-themes-disabled" ? (
      <PlayerShellPreview themeFlag={null} domainFlags={fixtureFlags} />
    ) : preview === "themes" ? (
      <ThemeEditor
        flag={{ key: "themeEditor", enabled: true, revision: 1 }}
        capabilityAvailable={true}
      />
    ) : preview === "themes-disabled" ? (
      <ThemeEditor flag={null} capabilityAvailable={false} />
    ) : preview === "feature-flags" ? (
      <FeatureFlagsPreview />
    ) : (
      <DesignSystemPreview />
    )}
  </StrictMode>,
);
