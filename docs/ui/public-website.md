# Phase 3.3: Cinematic public website

Status: functional website and cinematic refinement locally verified; owner visual approval, final reference artwork and public release gates remain open. See the [UI specification](phase-03-ui-specification.md), [design system](design-system.md), and ADR-018.

## Implementation

The production React entry now renders the cinematic PublicSite instead of the starter screen. The homepage includes brand navigation, responsive artwork, the Forge Infinite Adventures heading, two real navigation actions, three planned feature cards, a capability strip, the existing manual system API diagnostic and a footer. Mobile navigation is keyboard operable, closes on Escape and uses actual links. Skip-to-content moves focus without corrupting native fragment routing. Page headings and document titles reflect the current route.

The home, features, systems, pricing, downloads, community, roadmap, changelog, help, status, about and legal pages have real informational layouts. Demo, login, registration, app and admin display explicitly unavailable states. Unknown paths render a client-side not-found view; the existing SPA asset fallback still returns HTTP 200 for unknown document paths, not a server-side 404. API 404 behavior is unchanged. Public profile routes are deferred until privacy and identity implementation. No public content is inferred from a placeholder.

Web uses normal pathname links, compatible with the existing SPA fallback. Native uses root-relative fragment paths (for example /#/features) to avoid relying on the installed asset protocol's deep-path fallback. No new router dependency or Worker configuration. Native navigation is verified only in the Chromium origin/CSP simulation, not an actual installed WebView. Links and routing do not authorize access to protected resources. Future app routes will need authentication before exposing account or administrative UI.

## Assets and visual fidelity

The approved mockup shows a full-bleed fantasy landscape, with adventurers and floating castles. The refined implementation uses separate text-free image crops from the existing brand illustration, rather than the earlier boxed wordmark artwork. The dragon/castle foreground extends behind the desktop hero and feature band; a floating-castle scene fades in behind the right-hand panel. Mobile displays the foreground artwork above the hero. The panel, luminous borders, crest, gold/pink primary action, card backgrounds and ornamental details are CSS and semantic HTML. Feature headings link to their actual informational pages. No static UI screenshot is used as the page.

The exact owner mockup was verified in the conversation workspace against the SHA-256 recorded in the UI specification. A clean 805 × 503 crop (x=0–805, y=112–615, excluding navigation and feature cards) is available for owner review separately; it has not been transferred into the PC repository. The current source crops differ from that reference, especially the dragon versus adventurers. A higher-resolution art-only source and final owner approval are still preferred. All source artwork is retained and no third-party art was fetched.

Current derived files:

| Asset                   | Source crop (pixels)                                       | Output                   |
| ----------------------- | ---------------------------------------------------------- | ------------------------ |
| book-emblem.webp        | Block_logo.png, 1180 × 770 at (37, 35)                     | 256 × 167, 26,104 bytes  |
| landscape-west-480.webp | endless-codex-homepage-3840.webp, 1100 × 1000 at (0, 0)    | 480 × 436, 48,948 bytes  |
| landscape-west-960.webp | Same west crop                                             | 960 × 873, 128,152 bytes |
| landscape-east-960.webp | endless-codex-homepage-3840.webp, 1200 × 1000 at (2640, 0) | 960 × 800, 107,984 bytes |

Vite fingerprints the local WebP imports. The larger original art and the previous emblem/realm variants remain unchanged. public/favicon-48.png remains the correctly typed optimized favicon. Inter is locally bundled, with system serif display typography. Artwork is decorative and suppressed in forced-colors and explicit high-contrast surface mode; the content reflows without a blank hero column. The normal surface retains a dark panel and base-color fallback. No continuous animation or new dependencies. All functional text is HTML; no game system logos, invented account/campaign statistics or unverified compatibility claims. Final asset provenance/licensing review remains a release requirement.

## Availability and privacy

Pricing presents approved planned base prices and free tier, not purchase offers or finalized entitlements. No game system is claimed playable, no public installers are advertised, and no live multiplayer, AI or account access is implied. The repository is private as inspected; no official public Discord invite was found in the tracked documentation. Community destinations remain unavailable until the owner supplies verified public links. Draft privacy/terms/EULA are not published as adopted policies. The bundled Inter license remains accessible.

The manual API diagnostic checks only ping/version, does not claim global uptime and sends nothing until activated. The existing optional per-page Faro consent remains unchanged. No new telemetry, account, payment or AI requests; no secrets or new dependency. Web page navigation reloads the document and requires new consent per page. Native Faro remains disabled.

## Verification

Use pnpm dev to review the application on localhost:5173. Run the existing build and browser gate with pinned dependencies. scripts/trpc/verify-local.mjs exercises the built app against the isolated actual local Worker, verifies hero image loading, mobile navigation, Escape, skip link focus, history, five viewport widths, direct route entry and explicit unavailable routes, then checks typed diagnostic batching/failure/recovery for both web and simulated packaged origins. The refined artwork test additionally verifies forced-colors suppression, single-column reflow, visible focus and 44px action targets. Desktop and mobile screenshots were reviewed from the built local site. Foundation tests cover route resolution. The separate Faro synthetic browser test now interacts with the actual public site after withdrawal, then reloads and verifies fresh opt-in. All external traffic is intercepted. No production calls.

Remaining: exact mockup art transfer/higher-resolution source and owner visual approval, actual native package, complete accessibility review, public community/download destinations, approved legal texts and public release gates. Do not deploy on the basis of local UI verification.
