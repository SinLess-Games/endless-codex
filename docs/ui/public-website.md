# Phase 3.3: Cinematic public website

Status: initial functional website, local review; final artwork and public release gates remain open. See the [UI specification](phase-03-ui-specification.md), [design system](design-system.md), and ADR-018.

## Implementation

The production React entry now renders the cinematic PublicSite instead of the starter screen. The homepage includes brand navigation, responsive artwork, the Forge Infinite Adventures heading, two real navigation actions, three planned feature cards, a capability strip, the existing manual system API diagnostic and a footer. Mobile navigation is keyboard operable, closes on Escape and uses actual links. Skip-to-content moves focus without corrupting native fragment routing. Page headings and document titles reflect the current route.

The home, features, systems, pricing, downloads, community, roadmap, changelog, help, status, about and legal pages have real informational layouts. Demo, login, registration, app and admin display explicitly unavailable states. Unknown paths render a client-side not-found view; the existing SPA asset fallback still returns HTTP 200 for unknown document paths, not a server-side 404. API 404 behavior is unchanged. Public profile routes are deferred until privacy and identity implementation. No public content is inferred from a placeholder.

Web uses normal pathname links, compatible with the existing SPA fallback. Native uses root-relative fragment paths (for example /#/features) to avoid relying on the installed asset protocol's deep-path fallback. No new router dependency or Worker configuration. Native navigation is verified only in the Chromium origin/CSP simulation, not an actual installed WebView. Links and routing do not authorize access to protected resources. Future app routes will need authentication before exposing account or administrative UI.

## Assets and visual fidelity

The approved reference mockup shows a clean fantasy landscape behind the composition. That separate art layer is not present in the repository. This version reuses the existing approved branding illustration as a left-side image instead of stretching a full mockup or placing text over the embedded logo. A separate clean landscape, foreground ornament layers and further cinematic art direction remain to be supplied/reviewed before final visual approval.

Derived from existing repository artwork, without downloading third-party imagery:

- src/ui/assets/brand/emblem.webp: 192px square from public/Images/logos/Block_logo.png.
- src/ui/assets/brand/realm-640.webp and realm-1280.webp: resized WebP variants from the existing 960px and 1920px homepage wordmark art. The desktop file is about 232 KiB; the mobile file about 68 KiB. Original assets are retained. Vite bundles the derivatives with fingerprinted filenames.
- public/favicon-48.png: 48px PNG from Block_logo.png. The HTML links to this correctly typed favicon instead of the old oversized mislabeled ICO. The old file is retained.

Inter is locally bundled, with system serif display typography and CSS ornaments. All functional text is HTML; no game system logos, mockup account/campaign statistics or unverified compatibility claims. The visual composition is a first version, not the exact selected mockup. Assets still require the normal release provenance/licensing review.

## Availability and privacy

Pricing presents approved planned base prices and free tier, not purchase offers or finalized entitlements. No game system is claimed playable, no public installers are advertised, and no live multiplayer, AI or account access is implied. The repository is private as inspected; no official public Discord invite was found in the tracked documentation. Community destinations remain unavailable until the owner supplies verified public links. Draft privacy/terms/EULA are not published as adopted policies. The bundled Inter license remains accessible.

The manual API diagnostic checks only ping/version, does not claim global uptime and sends nothing until activated. The existing optional per-page Faro consent remains unchanged. No new telemetry, account, payment or AI requests; no secrets or new dependency. Web page navigation reloads the document and requires new consent per page. Native Faro remains disabled.

## Verification

Use pnpm dev to review the application on localhost:5173. Run the existing build and browser gate with pinned dependencies. scripts/trpc/verify-local.mjs exercises the built app against the isolated actual local Worker, verifies hero image loading, mobile navigation, Escape, skip link focus, history, five viewport widths, direct route entry and explicit unavailable routes, then checks typed diagnostic batching/failure/recovery for both web and simulated packaged origins. Foundation tests cover route resolution. The separate Faro synthetic browser test now interacts with the actual public site after withdrawal, then reloads and verifies fresh opt-in. All external traffic is intercepted. No production calls.

Remaining: clean landscape/visual approval, actual native package, complete accessibility review, public community/download destinations, approved legal texts and public release gates. Do not deploy on the basis of local UI verification.
