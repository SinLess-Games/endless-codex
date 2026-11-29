# Phase 3.3: Cinematic public website

Status: Phase 3.3 engineering implementation locally verified; final owner visual review and public release gates remain open. See the [UI specification](phase-03-ui-specification.md), [design system](design-system.md), and ADR-018.

## Implementation

The production React entry renders the cinematic website directly through `src/ui/App.tsx` instead of the starter screen. The homepage includes brand navigation, responsive artwork, the Forge Infinite Adventures heading, two real navigation actions, three planned feature cards, a capability strip, a compact site utility dialog with navigation and optional analytics controls. Mobile navigation is keyboard operable, closes on Escape and uses actual links. Skip-to-content moves focus without corrupting native fragment routing. Page headings and document titles reflect the current route.

The home, features, systems, pricing, downloads, community, roadmap, changelog, help, status, about and legal pages have real informational layouts. Demo, login, registration, app and admin display explicitly unavailable states. Unknown paths render a client-side not-found view; the existing SPA asset fallback still returns HTTP 200 for unknown document paths, not a server-side 404. API 404 behavior is unchanged. Public profile routes are deferred until privacy and identity implementation. No public content is inferred from a placeholder.

Web uses normal pathname links, compatible with the existing SPA fallback. Native uses root-relative fragment paths (for example /#/features) to avoid relying on the installed asset protocol's deep-path fallback. No new router dependency or Worker configuration. Native navigation is verified only in the Chromium origin/CSP simulation, not an actual installed WebView. Links and routing do not authorize access to protected resources. Future app routes will need authentication before exposing account or administrative UI.

## Assets and visual fidelity

The owner selected the new generated landscape, Enchanted Realm Beneath the Cosmic Moon, for the homepage. The supplied source PNG (1672 × 941, SHA-256 0ae331ee4c823584118b1b6408e76f357be925854f2bb74147617a2cc1a1658c) was verified against the chat-generated image. It replaces the temporary dragon/castle crops with one continuous, text-free panoramic scene. Desktop uses a full-width backdrop with a dark header/fade overlay; mobile displays the entire composition above the hero. The existing live navigation, hero panel, feature cards, and buttons remain HTML/CSS. Feature cards use decorative gradients without redundant image downloads.

| Asset                     | Dimensions |   Bytes |
| ------------------------- | ---------- | ------: |
| celestial-realm-640.webp  | 640 × 360  |  89,160 |
| celestial-realm-1280.webp | 1280 × 720 | 298,532 |
| celestial-realm-1672.webp | 1672 × 941 | 446,162 |

Variants derive from the owner's PNG using ImageMagick resize, metadata stripping and WebP quality 85. A responsive srcset lets the browser select the appropriate resolution. The existing source PNG and earlier mockup crop in the owner's local public/Images directory are preserved as untracked files; only the optimized derivatives are included in this change. Previously tracked brand and landscape assets remain unchanged. Vite fingerprints the new image imports. The high-contrast and forced-colors modes suppress the decorative landscape and reflow the hero. No new dependency or continuous animation. Final asset provenance/licensing review remains a release requirement.

## Single-screen composition

The owner requested a closer match to the reference and no homepage scrolling. At 1648 × 928 the hero panel starts at approximately (816, 112), is 757 × 455, the feature row begins at y=629 and the capability strip begins at y=816. At 1366 × 685 the complete desktop composition fits the viewport. Use bounded viewport-relative spacing, a translucent backdrop-blurred panel, vector crests, dark illuminated buttons and three ornate feature cards. The Play Now and Start Your Adventure links lead to the explicitly unavailable app route; Explore Features remains the real alternative to a nonexistent overview video. No fabricated account counts, unsupported game system names or licensing claims.

The homepage has no long footer or diagnostic section. More & privacy opens an accessible modal with site links and the optional per-document performance analytics controls; withdrawal survives closing and reopening this modal. Service Status retains the on-demand diagnostic. Secondary pages retain their normal footer and content flow. Compact screens present the hero and feature-page navigation rather than compressing all three cards. Short phone viewports use the artwork as a backdrop. Tested standard desktop and compact viewports fit without document scrolling. Do not globally lock overflow: enlarged text, unusual viewports, long secondary pages and dialogs retain accessible reflow if needed. Actual native devices remain unverified.

## Availability and privacy

Pricing presents approved planned base prices and free tier, not purchase offers or finalized entitlements. No game system is claimed playable, no public installers are advertised, and no live multiplayer, AI or account access is implied. The owner supplied the official [Discord invitation](https://discord.gg/q8YePmsK3r); a read-only Discord API lookup on November 29, 2026 returned the Sinless Games server and no expiration timestamp. The owner also supplied the [GitHub repository](https://github.com/SinLess-Games/endless-codex). GitHub metadata confirms it is private; the UI explicitly indicates authorized access is required. The web Community page and secondary-page footer open both destinations in separate tabs with noopener/noreferrer. The native Community page displays selectable URLs, and its footer links to Community, until a least-privilege external opener is implemented and tested. No Tauri capability or CSP changes. Invite validity and repository visibility can change. No public issue access is promised. Draft privacy/terms/EULA are not published as adopted policies. The bundled Inter license remains accessible.

The manual API diagnostic is accessible on Service Status from the homepage utility dialog. It checks only ping/version, does not claim global uptime and sends nothing until activated. The existing optional per-page Faro consent remains unchanged. No new telemetry, account, payment or AI requests; no secrets or new dependency. Web page navigation reloads the document and requires new consent per page. Native Faro remains disabled.

## Verification

Use pnpm dev to review the application on localhost:5173. Run the existing build and browser gate with pinned dependencies. scripts/trpc/verify-local.mjs exercises the built app against the isolated actual local Worker, verifies hero image loading, mobile navigation, Escape, skip link focus, history, five viewport widths, direct route entry and explicit unavailable routes, then checks typed diagnostic batching/failure/recovery for both web and simulated packaged origins. The refined artwork test additionally verifies forced-colors suppression, single-column reflow, visible focus and 44px action targets. Desktop and mobile screenshots were reviewed from the built local site. The single-screen test asserts document scrollHeight fits 1648 × 928, 1366 × 685, 390 × 844, 320 × 568 and 768 × 1024, and confirms all desktop feature cards and capability strip are visible. It also exercises the utility dialog and Service Status route. Foundation tests cover route resolution. The separate Faro synthetic browser test now interacts with the actual public site after withdrawal, then reloads and verifies fresh opt-in. All external traffic is intercepted. No production calls.

Remaining: owner review of the integrated landscape and page, actual native package, complete accessibility review, public repository access and verified download destinations, approved legal texts and public release gates. Do not deploy on the basis of local UI verification.

## Legal page previews

The dedicated `/privacy-policy`, `/terms-of-use`, `/eula` and `/licenses` routes are linked from More & privacy, the legal overview and the secondary-page footer. Local Vite development renders the existing internal Markdown drafts for review; distributed builds exclude them and show an approval-pending notice. The documents have not been adopted. Do not enable agreement acceptance or publish the drafts until the legal release register is resolved.

Legal regression tests in `tests/unit/foundation/legal-pages.test.ts` cover the Markdown document structure, approved draft pricing, web/native cross-links and development versus production rendering. The existing browser gate checks emitted client assets for internal draft markers, opens all four pages through the utility dialog, follows their cross-links and legal overview, and checks narrow-screen reflow in web and simulated native routing.

## Secondary pages and milestone verification

Features, Game Systems, Downloads, Roadmap and Changelog have dedicated development highlight layouts. Pricing uses three explicitly unavailable planned plans and a separate AI-credit information panel. All informational pages share a responsive celestial header and related navigation. Legal pages reuse the existing internal source documents in development; production builds display pending-approval notices and the verified Inter font notice, not the internal attribution research. No new live checkout, authentication, installers or rulesets are exposed.

Local verification on November 29, 2026: TypeScript, ESLint, formatting, production build, 295 foundation tests, configured coverage thresholds, built browser/Worker integration for web and simulated Tauri, shared design-system checks, and three Rust native contract tests passed. Browser checks include all four legal routes, responsive secondary pages at 320 and 1280 pixels, pricing, cross-links and draft exclusion from emitted client assets. The shared design-system checks include computed contrast, keyboard navigation, focus, RTL, forced colors and responsive reflow. Development visual smoke checks passed for Features, Game Systems, Pricing, EULA and Licenses.

The local toolchain differs from the pinned versions; browser and Rust checks used temporary NixOS library paths. No actual packaged WebView was launched: the remote session has no graphical display and the Tauri CLI needs a NixOS native-library environment. Full assistive-technology and owner visual review, pinned CI, legal adoption, release-specific license notices, platform distribution and production readiness remain separate gates. Existing local lockfile edits and untracked original artwork are not part of the UI change; do not deploy the dirty local build.
