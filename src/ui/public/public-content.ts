import {
  BookOpen,
  Compass,
  Layers,
  Monitor,
  Smartphone,
  Sparkles,
  Users,
  Shield,
  CheckCircle,
  Circle,
  ScrollText,
} from "lucide-react";
import type { PublicRoute } from "./routes";

export const publicPageLinks: Partial<Record<PublicRoute, PublicRoute[]>> = {
  "/features": ["/systems", "/roadmap", "/pricing"],
  "/systems": ["/licenses", "/roadmap"],
  "/downloads": ["/eula", "/status"],
  "/community": ["/roadmap", "/help"],
  "/roadmap": ["/features", "/changelog"],
  "/changelog": ["/roadmap"],
  "/help": ["/community", "/privacy-policy"],
  "/status": ["/help"],
  "/about": ["/features", "/community", "/legal"],
};

export const highlights = {
  "/features": [
    {
      icon: BookOpen,
      title: "Build your worlds",
      text: "Multiple campaigns, guided character creation and a system-aware codex.",
    },
    {
      icon: Users,
      title: "Choose your Game Master",
      text: "Human, AI and assisted storytelling are planned.",
    },
    {
      icon: Sparkles,
      title: "Shape your experience",
      text: "Personal themes, dockable workspaces and accessible controls.",
    },
  ],
  "/systems": [
    {
      icon: Layers,
      title: "System catalog",
      text: "No playable rulesets are available in this preview. Entries will be added only after rules and content rights are verified.",
    },
    {
      icon: Shield,
      title: "Licensed by design",
      text: "Each campaign will use one supported system; original and independently licensed content remain distinct.",
    },
  ],
  "/downloads": [
    {
      icon: Monitor,
      title: "Windows · Linux · macOS",
      text: "Desktop packages are planned. No verified installers are available.",
    },
    {
      icon: Smartphone,
      title: "Android · iOS",
      text: "Mobile distribution is planned. No verified public mobile build is available.",
    },
  ],
  "/roadmap": [
    {
      icon: CheckCircle,
      title: "Foundation",
      text: "Local system API and initial UI components established.",
    },
    {
      icon: Compass,
      title: "Interface",
      text: "Public website and workspace foundations are in development.",
    },
    {
      icon: Circle,
      title: "Gameplay and services",
      text: "Accounts, rules, AI and commerce remain future implementation.",
    },
  ],
  "/changelog": [
    {
      icon: ScrollText,
      title: "No public releases yet",
      text: "Verified release notes will appear here when distribution is approved.",
    },
  ],
} as const;

export function hasPublicHighlights(route: PublicRoute | null): boolean {
  return route !== null && Object.hasOwn(highlights, route);
}
