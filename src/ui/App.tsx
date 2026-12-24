import { SignOutButton } from "@/ui/account/SignOutButton";
import { RecoverAccountDeletionPreview } from "@/ui/account/AccountDeletionPreview";
import { PublicProfilePreview } from "@/ui/account/PublicProfilePreview";
import { HostedDevPreferences } from "@/ui/account/HostedDevPreferences";
import { NativeAndroidSignIn } from "@/ui/account/NativeAndroidSignIn";
import { NativeDesktopSignIn } from "@/ui/account/NativeDesktopSignIn";
import { useAccountAppearance } from "@/ui/account/use-account-appearance";
import { AccountProfilePreview } from "@/ui/account/AccountProfilePreview";
import { SignInDialog } from "@/ui/account/SignInDialog";
import { AccountHome } from "@/ui/account/AccountHome";
import { useAccountNavigation } from "@/ui/account/use-account-navigation";
import { AuthEmailPreview } from "@/ui/account/AuthEmailPreview";
import {
  authEmailPreviewRoutes,
  isAuthEmailPreviewPath,
} from "@/ui/account/auth-email-preview-routes";
import { AuthorizationPreview } from "@/ui/account/AuthorizationPreview";
import { ConnectionsPreview } from "@/ui/account/ConnectionsPreview";
import { SessionsPreview } from "@/ui/account/SessionsPreview";
import { PasskeyPreview } from "@/ui/account/PasskeyPreview";
import { AuthenticatorEnrollmentPreview } from "@/ui/account/AuthenticatorEnrollmentPreview";
import {
  lifetimePremiumPreview,
  lifetimePremiumPrice,
} from "@/shared/constants/lifetime-premium-preview";
import { HelpSearch } from "@/ui/support/HelpSearch";
import { useEffect, useRef, useState, type ComponentProps } from "react";
import {
  ArrowRight,
  BookOpen,
  Compass,
  ExternalLink,
  Infinity as InfinityIcon,
  Layers,
  Menu,
  Shield,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { isTauri } from "@tauri-apps/api/core";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { CelestialDivider, CelestialFrame } from "@/components/ui/celestial-ornament";
import { DesignSurface } from "@/ui/design/DesignSurface";
import { ApiDiagnostic } from "./public/ApiDiagnostic";
import { LegalPage } from "./public/LegalPage";
import { PublicHighlights, PricingCards } from "./public/PublicHighlights";
import { publicPageLinks, hasPublicHighlights } from "./public/public-content";
import {
  publicHref,
  publicRoutes,
  resolvePublicRoute,
  isLegalRoute,
  legalRoutes,
  type PublicRoute,
} from "./public/routes";
import emblem from "@/ui/assets/brand/book-emblem.webp";
import landscapeSmall from "@/ui/assets/brand/celestial-realm-640.webp";
import landscapeMedium from "@/ui/assets/brand/celestial-realm-1280.webp";
import landscapeLarge from "@/ui/assets/brand/celestial-realm-1672.webp";
import "./public/public-site.css";
import "./public/home-page.css";
import "./account/account-appearance.css";

const discordInvite = "https://discord.gg/q8YePmsK3r";
const githubRepository = "https://github.com/SinLess-Games/endless-codex";

const navigation: PublicRoute[] = ["/", "/features", "/systems", "/community"];
const footerLinks: PublicRoute[] = [
  "/pricing",
  "/downloads",
  "/roadmap",
  "/changelog",
  "/help",
  "/status",
  "/about",
  "/legal",
  ...legalRoutes,
];

const features = [
  {
    icon: BookOpen,
    title: "Create Worlds",
    description: "Shape settings, characters and lore with planned worldbuilding tools.",
    path: "/features",
  },
  {
    icon: Users,
    title: "Run & Play Together",
    description: "Human, AI and AI-assisted Game Master experiences are part of the vision.",
    path: "/features",
  },
  {
    icon: Layers,
    title: "Explore Game Systems",
    description: "A system-aware platform for supported, appropriately licensed rulesets.",
    path: "/systems",
  },
] as const;

const pageContent: Partial<
  Record<PublicRoute, { intro: string; sections: { title: string; text: string }[] }>
> = {
  "/features": {
    intro: "The experience we are building, one chapter at a time.",
    sections: [
      {
        title: "Campaigns and characters",
        text: "The planned application supports multiple campaigns and characters, guided and manual creation, and system-aware sheets.",
      },
      {
        title: "Storytelling and adventure",
        text: "The planned experience includes AI, human and AI-assisted Game Masters, narrative and tactical combat, and contextual journals.",
      },
      {
        title: "Make it your own",
        text: "Personal themes, configurable accessibility, dockable workspaces and optional audio and cinematic media are planned.",
      },
    ],
  },
  "/systems": {
    intro:
      "One platform, distinct rulesets. Supported content will be listed only after implementation and licensing verification.",
    sections: [
      {
        title: "System-aware design",
        text: "Each campaign will use a supported game system. Rules, character sheets and mechanics will reflect that system.",
      },
      {
        title: "Content rights",
        text: "Original or appropriately licensed material is required. No third-party ruleset is claimed as playable in this preview.",
      },
    ],
  },
  "/pricing": {
    intro:
      "Planned subscription structure. Billing is not active; exact entitlements, taxes and regional pricing are not finalized.",
    sections: [
      {
        title: "Free · $0",
        text: "A permanent free tier is planned, with defined AI usage allowances.",
      },
      { title: "Monthly · $9.99 USD", text: "Planned base monthly subscription price." },
      { title: "Annual · $99.99 USD", text: "Planned base annual subscription price." },
      {
        title: lifetimePremiumPreview.name + " · " + lifetimePremiumPrice + " USD one time",
        text: lifetimePremiumPreview.description,
      },
      {
        title: "Additional AI credits",
        text: "Optional purchased AI credits will not expire. Pack pricing and usage allowances remain undecided.",
      },
    ],
  },
  "/downloads": {
    intro: "Native applications are in development. No verified public installer is listed here.",
    sections: [
      {
        title: "Desktop",
        text: "Windows, Linux and macOS packaging are planned. Verified public downloads will appear after release approval.",
      },
      {
        title: "Mobile",
        text: "Android and iOS support are planned. No public mobile release is available here.",
      },
    ],
  },
  "/community": {
    intro: "Connect with the SinLess Games community as Endless Codex takes shape.",
    sections: [
      {
        title: "Discord",
        text: "Join the SinLess Games Discord server to connect with the community.",
      },
      {
        title: "GitHub",
        text: "Visit the Endless Codex development repository. The repository is currently private and requires authorized GitHub access.",
      },
    ],
  },
  "/roadmap": {
    intro: "A transparent look at the development direction, not a release calendar.",
    sections: [
      {
        title: "Foundation",
        text: "The system API, local integration tests and initial design system are established in development.",
      },
      {
        title: "Interface",
        text: "The public website, themes, workspace navigation, campaign and character interfaces are in the UI development plan.",
      },
      {
        title: "Gameplay and accounts",
        text: "Authentication, licensed rules, game execution, AI services and commerce require further implementation and verification.",
      },
    ],
  },
  "/changelog": {
    intro: "Public release notes will be listed here after verified releases.",
    sections: [
      {
        title: "Development preview",
        text: "No public release history has been published through this page.",
      },
    ],
  },
  "/help": {
    intro:
      "Search the available help topics and check the system API. Private support services are not connected.",
    sections: [
      {
        title: "Connection troubleshooting",
        text: "Use Service Status to check the client's connection. If the check fails, verify connectivity and retry.",
      },
      {
        title: "Future support",
        text: "The public help index is available. Support tickets and documentation-grounded AI assistance are planned.",
      },
    ],
  },
  "/about": {
    intro: "Endless Codex is an evolving roleplaying application by SinLess Games.",
    sections: [
      {
        title: "Our direction",
        text: "A cinematic public experience, a comfortable player workspace and system-aware roleplaying tools. Development is ongoing.",
      },
    ],
  },
  "/legal": {
    intro:
      "Legal policies and licensing notices are under review. This preview does not present draft agreements as adopted terms.",
    sections: [
      {
        title: "Privacy, terms and EULA",
        text: "Final public documents, effective dates and release approvals are pending.",
      },
      {
        title: "Software and content",
        text: "Verified notices and attributions will accompany the approved release. The bundled Inter font license is available in the application assets.",
      },
    ],
  },
  "/demo": {
    intro: "A limited scripted public adventure is planned for a later UI milestone.",
    sections: [
      {
        title: "Demo release pending",
        text: "A local scripted interface preview exists. Public release requires an implemented, approved ruleset and release authorization. It is not available in this build.",
      },
    ],
  },
  "/login": {
    intro: "Account authentication is not available in this build.",
    sections: [
      {
        title: "Planned sign-in methods",
        text: "Native email and password, Discord, Google and GitHub. No credentials are collected here.",
      },
    ],
  },
  "/register": {
    intro: "Registration is not available in this build.",
    sections: [
      {
        title: "Account creation",
        text: "The account and security systems must be implemented and verified before registration opens.",
      },
    ],
  },
  "/app": {
    intro: "The gameplay application is not available in this build.",
    sections: [
      {
        title: "Under development",
        text: "The application shell, authentication and gameplay systems are planned. This page does not grant account or campaign access.",
      },
    ],
  },
  "/admin": { intro: "Administration is not available.", sections: [] },
};

function SiteLink({
  path,
  native,
  current,
  children,
  ...props
}: Omit<ComponentProps<"a">, "href"> & {
  path: PublicRoute;
  native: boolean;
  current?: boolean;
}) {
  return (
    <a {...props} href={publicHref(path, native)} aria-current={current ? "page" : undefined}>
      {children}
    </a>
  );
}

function SiteHeader({
  route,
  native,
  hostedAuth,
  signedIn,
}: {
  route: PublicRoute | null;
  native: boolean;
  hostedAuth: boolean;
  signedIn: boolean | null;
}) {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLButtonElement>(null);
  return (
    <header
      className="site-header"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          setOpen(false);
          menu.current?.focus();
        }
      }}
    >
      <SiteLink path="/" native={native} className="site-brand" onClick={() => setOpen(false)}>
        <img src={emblem} alt="" width="256" height="167" />
        <span className="site-wordmark">
          <span>Endless</span>
          <span>Codex</span>
        </span>
      </SiteLink>
      <Button
        variant="outline"
        size="icon"
        ref={menu}
        className="site-menu-toggle"
        aria-label={open ? "Close navigation" : "Open navigation"}
        aria-expanded={open}
        aria-controls="site-navigation"
        onClick={() => setOpen(!open)}
      >
        {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
      </Button>
      <nav id="site-navigation" aria-label="Main navigation" className="site-nav" data-open={open}>
        {navigation.map((path) => (
          <SiteLink
            key={path}
            path={path}
            native={native}
            current={route === path}
            onClick={() => setOpen(false)}
          >
            {publicRoutes[path]}
          </SiteLink>
        ))}
        {!native &&
          (hostedAuth || ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)) &&
          (signedIn === true ? (
            <>
              <Button asChild variant="outline">
                <a href="/account">My account</a>
              </Button>
              <SignOutButton />
            </>
          ) : signedIn === false ? (
            <>
              <SignInDialog />
              <a href="/account/register-preview">Sign up</a>
            </>
          ) : null)}
        <Button
          asChild
          variant="celestial"
          className="site-nav-cta"
          tooltip="View game availability"
        >
          <SiteLink path="/app" native={native} onClick={() => setOpen(false)}>
            <Sparkles aria-hidden="true" /> Play Now
          </SiteLink>
        </Button>
      </nav>
    </header>
  );
}

// Decorative vector ornaments are independent of text, hit targets and focus.
function HeroCrest({ bottom = false }: { bottom?: boolean }) {
  return (
    <svg
      className={"site-hero-crest" + (bottom ? " site-hero-crest-bottom" : "")}
      viewBox="0 0 320 38"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2 19 Q52 1 109 13 L142 19 M178 19 L211 13 Q268 1 318 19"
        stroke="#65dfff"
        strokeWidth="1.1"
        opacity=".7"
      />
      <path
        d="M2 19 H139 Q151 19 160 2 Q169 19 181 19 H318 M110 19 Q147 20 160 36 Q173 20 210 19"
        stroke="#ffd394"
        strokeWidth="1.2"
      />
      <path
        d="M160 2 Q163 15 175 19 Q163 23 160 36 Q157 23 145 19 Q157 15 160 2Z"
        fill="#d898ff"
        stroke="#fff1db"
        strokeWidth="1.3"
      />
      <path d="M160 11 L166 19 L160 27 L154 19Z" fill="#fff5dd" />
    </svg>
  );
}

function FeatureCrest() {
  return (
    <svg
      className="site-card-crest"
      viewBox="0 0 320 26"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2 24 H105 C129 24 132 5 160 5 C188 5 191 24 215 24 H318"
        stroke="#201934"
        strokeWidth="8"
      />
      <path
        d="M2 24 H105 C129 24 132 5 160 5 C188 5 191 24 215 24 H318"
        stroke="#ffd394"
        strokeWidth="1.4"
      />
    </svg>
  );
}

function Home({ native }: { native: boolean }) {
  return (
    <>
      <section className="site-hero" aria-labelledby="home-heading">
        <div className="site-hero-art">
          <picture>
            <img
              src={landscapeLarge}
              srcSet={
                landscapeSmall +
                " 640w, " +
                landscapeMedium +
                " 1280w, " +
                landscapeLarge +
                " 1672w"
              }
              sizes="100vw"
              width="1672"
              height="941"
              alt="Two adventurers overlooking floating castles, luminous waterfalls and a celestial moon"
              fetchPriority="high"
            />
          </picture>
        </div>
        <div className="site-hero-panel">
          <HeroCrest />
          <div className="site-infinity" aria-hidden="true">
            <InfinityIcon />
          </div>
          <h1 id="home-heading">
            Forge Infinite <span>Adventures</span>
          </h1>
          <div className="site-headline-flare" aria-hidden="true" />
          <p className="site-hero-copy">
            A roleplaying platform in development. Create worlds, tell epic stories and explore
            supported game systems, all in one magical codex.
          </p>
          <div className="site-actions">
            <Button
              asChild
              variant="celestial"
              size="lg"
              className="site-primary"
              tooltip="View the development preview and game availability"
            >
              <SiteLink path="/app" native={native}>
                Start Your Adventure <Sparkles aria-hidden="true" />
              </SiteLink>
            </Button>
            <Button
              asChild
              variant="outline"
              size="lg"
              tooltip="Discover planned Endless Codex features"
            >
              <SiteLink path="/features" native={native}>
                Explore Features <ArrowRight aria-hidden="true" />
              </SiteLink>
            </Button>
          </div>
          <p className="site-preview-note">
            Development preview · Gameplay and accounts are not available yet.
          </p>
          <div className="site-pillars">
            <span>
              <Compass aria-hidden="true" /> Worldbuilding
            </span>
            <span>
              <BookOpen aria-hidden="true" /> Storytelling
            </span>
            <span>
              <InfinityIcon aria-hidden="true" /> Endless possibilities
            </span>
          </div>
          <HeroCrest bottom />
        </div>
      </section>
      <section aria-label="Planned platform features" className="site-feature-grid">
        {features.map(({ icon: Icon, title, description, path }) => (
          <CelestialFrame key={title} className="site-feature-card">
            <FeatureCrest />
            <Icon aria-hidden="true" className="site-card-icon size-9 text-ornament" />
            <h2>
              <SiteLink path={path} native={native}>
                {title}
              </SiteLink>
            </h2>
            <p>{description}</p>
          </CelestialFrame>
        ))}
      </section>
      <div className="site-benefits">
        <span className="site-eyebrow">Built for roleplaying</span>
        <SiteLink path="/systems" native={native}>
          <Layers aria-hidden="true" /> Planned rulesets
        </SiteLink>
        <SiteLink path="/features" native={native}>
          <Sparkles aria-hidden="true" /> Creative tools
        </SiteLink>
        <SiteLink path="/downloads" native={native}>
          <Compass aria-hidden="true" /> Web & native direction
        </SiteLink>
        <SiteLink path="/roadmap" native={native}>
          <Shield aria-hidden="true" /> Development roadmap
        </SiteLink>
        <HomeUtilities native={native} />
      </div>
    </>
  );
}

function HomeUtilities({ native }: { native: boolean }) {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          className="site-utility-trigger"
          tooltip="Site information, legal documents and privacy preferences"
        >
          More &amp; privacy
        </Button>
      </DialogTrigger>
      <DialogContent
        heading="Endless Codex"
        description="Site information, support and optional privacy preferences."
      >
        <nav aria-label="Additional site navigation" className="grid min-w-0 grid-cols-2 gap-3">
          {footerLinks.map((path) => (
            <Button
              key={path}
              asChild
              variant="outline"
              className="min-w-0 px-3 py-2 leading-snug break-words"
            >
              <SiteLink path={path} native={native}>
                {publicRoutes[path]}
              </SiteLink>
            </Button>
          ))}
          <Button asChild variant="outline" className="col-span-2 min-w-0 px-3 py-2 leading-snug">
            <SiteLink path="/community" native={native}>
              Community
            </SiteLink>
          </Button>
        </nav>
      </DialogContent>
    </Dialog>
  );
}

function CommunityLink({ children, ...props }: ComponentProps<"a">) {
  return (
    <a {...props} target="_blank" rel="noopener noreferrer">
      {children} <ExternalLink aria-hidden="true" className="size-4 shrink-0" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

function PublicPage({ route, native }: { route: PublicRoute | null; native: boolean }) {
  if (isLegalRoute(route)) {
    return <LegalPage route={route} native={native} />;
  }
  const content = route ? pageContent[route] : undefined;
  const heading = route ? publicRoutes[route] : "Page not found";
  return (
    <section className="site-subpage site-public-detail">
      <div className="site-detail-hero">
        <p className="site-eyebrow">Endless Codex · Development preview</p>
        <h1>{heading}</h1>
        <CelestialDivider />
        {route === "/status" ? (
          <p className="site-subpage-intro">
            The connection diagnostic below checks the system API on demand. Hosted uptime and
            individual service health are not reported by this page.
          </p>
        ) : (
          <p className="site-subpage-intro">
            {content?.intro ?? "The requested page is not available. Return to the Codex homepage."}
          </p>
        )}
      </div>
      {route === "/pricing" && <PricingCards native={native} />}
      <PublicHighlights route={route} />
      {route !== "/pricing" &&
        !hasPublicHighlights(route) &&
        content &&
        content.sections.length > 0 && (
          <div className="site-subpage-grid">
            {content.sections.map((section) => (
              <CelestialFrame key={section.title} className="site-detail-card">
                <h2 className="font-heading text-xl font-semibold">{section.title}</h2>
                <p className="mt-3 leading-relaxed text-muted-foreground">{section.text}</p>
                {route === "/community" &&
                  (section.title === "Discord" || section.title === "GitHub") && (
                    <div className="mt-4 space-y-3">
                      {native ? (
                        <>
                          <p className="text-sm text-muted-foreground">
                            Open this address in your browser:
                          </p>
                          <p className="select-all break-all font-mono text-sm">
                            {section.title === "Discord" ? discordInvite : githubRepository}
                          </p>
                        </>
                      ) : (
                        <Button asChild variant="celestial">
                          <CommunityLink
                            href={section.title === "Discord" ? discordInvite : githubRepository}
                          >
                            {section.title === "Discord"
                              ? "Join Discord"
                              : "View GitHub repository"}
                          </CommunityLink>
                        </Button>
                      )}
                    </div>
                  )}
              </CelestialFrame>
            ))}
          </div>
        )}
      {route === "/legal" && (
        <div className="flex flex-wrap gap-3">
          {legalRoutes.map((item) => (
            <Button key={item} asChild variant="outline">
              <SiteLink path={item} native={native}>
                {publicRoutes[item]}
              </SiteLink>
            </Button>
          ))}
          <a className="site-text-link self-center" href="/licenses/inter-OFL.txt">
            Inter font license
          </a>
        </div>
      )}
      {route && publicPageLinks[route] && (
        <nav aria-label="Related pages" className="flex flex-wrap gap-3">
          {publicPageLinks[route].map((item) => (
            <Button key={item} asChild variant="outline">
              <SiteLink path={item} native={native}>
                {publicRoutes[item]}
              </SiteLink>
            </Button>
          ))}
        </nav>
      )}
      {route === "/help" && <HelpSearch />}
      {route === "/help" && (
        <Button asChild variant="outline">
          <SiteLink path="/status" native={native}>
            Service Status
          </SiteLink>
        </Button>
      )}
      <Button asChild variant="outline">
        <SiteLink path="/" native={native}>
          Return home
        </SiteLink>
      </Button>
    </section>
  );
}

export default function App() {
  const native = isTauri();
  const localAccountPreview =
    !native && ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);
  const [hostedAuth, setHostedAuth] = useState(false);
  const [hostedAuthorization, setHostedAuthorization] = useState(false);
  const [hostedProfile, setHostedProfile] = useState(false);
  const [hostedExport, setHostedExport] = useState(false);
  useEffect(() => {
    if (native || window.location.origin !== "https://dev.endless-codex.com") return;
    const controller = new AbortController();
    void fetch("/api/v1/auth/hosted-preview", { cache: "no-store", signal: controller.signal })
      .then(async (response) => (response.ok ? await response.json() : null))
      .then((value: unknown) => {
        if (
          !controller.signal.aborted &&
          value &&
          typeof value === "object" &&
          "enabled" in value &&
          value.enabled === true
        ) {
          setHostedAuth(true);
          setHostedAuthorization("authorization" in value && value.authorization === true);
          setHostedProfile("profile" in value && value.profile === true);
          setHostedExport("accountExport" in value && value.accountExport === true);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [native]);
  const authPreview = localAccountPreview || hostedAuth;
  const signedIn = useAccountNavigation(authPreview);
  const path = window.location.pathname;
  const accountHome = authPreview && path === "/account";
  const emailPreviewTitle =
    authPreview && isAuthEmailPreviewPath(path) ? authEmailPreviewRoutes[path] : null;
  const localAuthorizationPreview =
    localAccountPreview && window.location.pathname === "/account/authorization-preview";
  const localAuthenticatorPreview =
    authPreview && window.location.pathname === "/account/authenticator-preview";
  const localPasskeyPreview =
    authPreview && window.location.pathname === "/account/passkey-preview";
  const localSessionsPreview =
    authPreview && window.location.pathname === "/account/sessions-preview";
  const localProfilePreview =
    (localAccountPreview || (hostedProfile && signedIn === true)) &&
    path === "/account/profile-preview";
  const sharedUsername =
    localAccountPreview || (hostedProfile && signedIn === true)
      ? /^\/players\/([A-Za-z][A-Za-z0-9_]{2,23})$/.exec(path)?.[1]
      : undefined;

  const localConnectionsPreview =
    authPreview && window.location.pathname === "/account/connections-preview";
  const [route, setRoute] = useState(() =>
    resolvePublicRoute(window.location.pathname, window.location.hash, native),
  );
  useEffect(() => {
    const update = () =>
      setRoute(resolvePublicRoute(window.location.pathname, window.location.hash, native));
    window.addEventListener("hashchange", update);
    window.addEventListener("popstate", update);
    return () => {
      window.removeEventListener("hashchange", update);
      window.removeEventListener("popstate", update);
    };
  }, [native]);
  const appearance = useAccountAppearance(
    (localAccountPreview || (hostedProfile && signedIn === true)) &&
      ((path.startsWith("/account/") && !emailPreviewTitle) ||
        route === "/app" ||
        route === "/admin"),
  );
  const previous = useRef(route);
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    if (previous.current !== route) {
      main.current?.focus();
      window.scrollTo(0, 0);
      previous.current = route;
    }
    document.title = accountHome
      ? "My account | Endless Codex"
      : localProfilePreview
        ? "Profile and preferences | Endless Codex"
        : emailPreviewTitle
          ? emailPreviewTitle + " | Endless Codex"
          : localAuthorizationPreview
            ? "Campaign access | Endless Codex"
            : localAuthenticatorPreview
              ? "Authenticator setup | Endless Codex"
              : localPasskeyPreview
                ? "Passkey setup | Endless Codex"
                : localSessionsPreview
                  ? "Active sessions | Endless Codex"
                  : localConnectionsPreview
                    ? "Connected accounts | Endless Codex"
                    : route === "/"
                      ? "Endless Codex | Forge Infinite Adventures"
                      : (route ? publicRoutes[route] : "Page not found") + " | Endless Codex";
  }, [
    route,
    accountHome,
    emailPreviewTitle,
    localAuthorizationPreview,
    localAuthenticatorPreview,
    localPasskeyPreview,
    localSessionsPreview,
    localConnectionsPreview,
    localProfilePreview,
  ]);
  if (authPreview && isAuthEmailPreviewPath(path)) {
    return (
      <DesignSurface surface="cinematic" className="site-root min-h-screen">
        <main>
          <AuthEmailPreview key={path} path={path} />
        </main>
      </DesignSurface>
    );
  }
  return (
    <DesignSurface
      surface="cinematic"
      className="site-root min-h-screen"
      data-home={route === "/"}
      data-account-art={accountHome || localProfilePreview || undefined}
      data-campaign-workspace={
        route === "/app" && (localAccountPreview || (hostedAuthorization && signedIn))
          ? true
          : undefined
      }
      highContrast={appearance?.highContrast}
      reducedMotion={appearance && (appearance.reducedMotion || appearance.lowStimulation)}
      data-account-low-stimulation={appearance?.lowStimulation || undefined}
      style={appearance ? { fontSize: `${appearance.textScale}%` } : undefined}
    >
      <a
        className="site-skip"
        href="#site-main"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
          main.current?.scrollIntoView();
        }}
      >
        Skip to main content
      </a>
      <div className="site-container">
        {!(route === "/app" && (localAccountPreview || (hostedAuthorization && signedIn))) && (
          <SiteHeader
            key={route ?? "missing"}
            route={route}
            native={native}
            hostedAuth={hostedAuth}
            signedIn={signedIn}
          />
        )}
        <main ref={main} id="site-main" tabIndex={-1} className="site-main">
          {native &&
            import.meta.env.VITE_DESKTOP_DEV_HOSTED === "true" &&
            /Linux/i.test(navigator.userAgent) &&
            !/Android/i.test(navigator.userAgent) && <NativeDesktopSignIn hosted />}

          {native &&
            import.meta.env.VITE_ANDROID_SIGN_IN_PREVIEW === "true" &&
            /Android/i.test(navigator.userAgent) && <NativeAndroidSignIn />}
          {native &&
            import.meta.env.DEV &&
            import.meta.env.VITE_DESKTOP_DEV_HOSTED !== "true" &&
            window.location.origin === "http://localhost:5173" &&
            /Linux/i.test(navigator.userAgent) &&
            !/Android/i.test(navigator.userAgent) && <NativeDesktopSignIn />}
          {window.location.origin === "https://dev.endless-codex.com" &&
          path === "/account/dev-preferences" ? (
            <HostedDevPreferences />
          ) : accountHome ? (
            <AccountHome
              signedIn={signedIn}
              profileEnabled={localAccountPreview || hostedProfile}
            />
          ) : (localAccountPreview || (hostedAuthorization && signedIn)) &&
            (route === "/app" || route === "/admin") ? (
            <AuthorizationPreview
              key={route}
              surface={route === "/admin" ? "staff" : "campaigns"}
              appearance={appearance}
            />
          ) : localAuthorizationPreview ? (
            <AuthorizationPreview appearance={appearance} />
          ) : localAuthenticatorPreview ? (
            <AuthenticatorEnrollmentPreview />
          ) : localPasskeyPreview ? (
            <PasskeyPreview />
          ) : localSessionsPreview ? (
            <SessionsPreview />
          ) : localAccountPreview && path === "/account/recover-deletion-preview" ? (
            <RecoverAccountDeletionPreview />
          ) : sharedUsername ? (
            <PublicProfilePreview key={sharedUsername} username={sharedUsername} />
          ) : localProfilePreview ? (
            <AccountProfilePreview hosted={!localAccountPreview} hostedExport={hostedExport} />
          ) : localConnectionsPreview ? (
            <ConnectionsPreview />
          ) : route === "/" ? (
            <Home key="home" native={native} />
          ) : (
            <PublicPage route={route} native={native} />
          )}
          {route === "/status" && (
            <div className="site-diagnostics">
              <ApiDiagnostic />
            </div>
          )}
        </main>
        {route !== "/" &&
          !(route === "/app" && (localAccountPreview || (hostedAuthorization && signedIn))) && (
            <footer className="site-footer">
              <nav aria-label="Footer navigation">
                {footerLinks.map((path) => (
                  <SiteLink key={path} path={path} native={native} current={route === path}>
                    {publicRoutes[path]}
                  </SiteLink>
                ))}
                {native ? (
                  <SiteLink path="/community" native={native} current={route === "/community"}>
                    Community
                  </SiteLink>
                ) : (
                  <>
                    <CommunityLink href={discordInvite}>Discord</CommunityLink>
                    <CommunityLink href={githubRepository}>GitHub (access required)</CommunityLink>
                  </>
                )}
              </nav>
              <p>Endless Codex · SinLess Games · Development preview</p>
            </footer>
          )}
      </div>
    </DesignSurface>
  );
}
