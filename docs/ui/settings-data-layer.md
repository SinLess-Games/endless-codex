# Phase 3.10: Settings, accessibility, localization and UI data boundaries

Open the loopback-only player preview at `http://localhost:5174/?preview=shell#/player/settings` after starting `pnpm exec vite --config scripts/ui/preview.config.mts`.

## Settings and accessibility

Searchable categories now include dedicated General, Appearance, Workspace, Keyboard shortcuts, Accessibility, Audio, Media and graphics, AI transparency, Gameplay, Account and subscription, Privacy and security, Notifications, Advanced and About sections. Search matches category labels and indexed keywords; matching sections are shown together. The existing appearance/theme editor and workspace shortcuts retain their own versioned storage.

A strict version-2 preferences payload uses the existing device storage key. Valid version-1 data migrates in memory with existing values preserved; the next successful save writes version 2. Malformed/oversized data restores defaults; save failures retain the last saved preferences. General reset requires confirmation and preserves themes and layouts. No private account or game persistence.

Accessibility presets and individual high-contrast, reduced-motion, low-stimulation and text-scale controls share the theme library, not a separate conflicting record. Reading width, spacing and narrative font apply to the player shell and reading sample. Caption/transcript preference is recorded; media is not generated. The existing design system implements keyboard navigation, focus, contrast and touch controls. WCAG 2.2 AA is a target, not a certification. Full screen-reader and native device verification remain separate gates.

## Audio, media, rendering and AI

Independent output volume/mute controls, separate microphone gain, narration rate, ducking and voice input preference. Master output starts muted and zero; no microphone or playback starts and no devices are enumerated. Text-only, balanced, cinematic and custom media preferences include scenes, portraits, items, animations, narration and soundscapes. Media cost and service availability are unknown. These preferences do not authorize recording or generation.

Adaptive graphics uses a bounded 45-frame foreground sample at initialization and visibility changes, with no storage, hardware identification or external telemetry. Slow rendering, battery saving and manual performance mode lower supported decoration. Custom quality controls expose particles, glow, blur, dice motion and preload preference. Runtime theme glow/blur and dice animation obey the effective policy; preloading is not implemented. Reduced motion and low stimulation override visual effects; no frame-rate guarantee.

AI transparency displays explicit unavailable values for provider/model, usage, costs, allowance, context and recent activity. Automatic routing only; no user API keys, provider selection or sensitive prompts. Global narrative style, pacing, guidance, response length, custom instructions, content boundaries and warnings are editable local preferences. Campaign overrides remain in the campaign editor. Mandatory safety, age and permission enforcement are future backend requirements; local preferences cannot override them. No separate training opt-in is collected and no change to public per-page Faro consent.

## Localization

Typed English catalog and locale registry, placeholder interpolation, plural rules, locale-aware dates/numbers, explicit English fallback, interface/narrative/voice preference labels, RTL layout preview and existing font fallbacks. Shell navigation and settings category labels use the catalog, as do some history and resource labels. English is the only supported locale; complete extraction of remaining UI literals and translation of other languages are not claimed. No licensed rules translations.

## UI data contracts

The generic resource discriminated union distinguishes unavailable, idle, loading, confirmed data, error and cancelled; refresh failure/cancellation may retain prior confirmed data without claiming success. Private resource keys require explicit account UUID, session epoch and campaign UUID/null, with a bounded resource name. A TanStack Query cache helper cancels and removes private queries without deleting public keys. The reusable private read policy validates returned data before caching, consumes cancellation signals, deduplicates pending requests for identical keys, treats data as immediately stale, and uses five-minute inactive memory retention (TanStack browser default), no automatic retry and online network mode. Exact-resource invalidation cancels pending reads and marks the selected key stale without silently refetching. A future authenticated adapter must stop private observers before cleanup, await removal before mounting a new session, and explicitly refresh affected views after a confirmed mutation. No disk cache, offline mutation queue, or cross-account placeholder data is introduced. The future authenticated lifecycle must supply trusted scope, call invalidation on session changes, validate response schemas and enforce server permissions. These helpers do not create an authenticated client or expose a domain router.

Advanced settings includes an explicitly manual local lifecycle fixture, showing retry, cancel and previous confirmed fixture data without sending requests. The production public system diagnostic continues using the existing typed tRPC transport and anonymous credentials policy. No new requests, infrastructure, persistence, external telemetry or secrets.

## Cache coverage across Phase 3.1–3.11

| Milestone | Current cache or storage boundary                                                                                                                                                                                             |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.1–3.2   | Documentation and build-time primitives; fingerprinted static assets use the existing immutable asset policy.                                                                                                                 |
| 3.3       | Public marketing assets are fingerprinted; HTML and mutable public content retain existing revalidation. API diagnostics remain manual, with no-store HTTP responses.                                                         |
| 3.4–3.7   | Themes, navigation preferences, dock layouts and onboarding preferences are bounded, versioned local device settings, not private data caches. Dashboard data remains unavailable until authenticated reads exist.            |
| 3.8–3.9   | Campaigns, characters, narrative, inventory, combat and history are temporary previews. Future confirmed private reads may use the scoped policy; mutations and authoritative gameplay remain online-only.                    |
| 3.10      | Typed resource lifecycle, validated read options, exact-key invalidation and private session cleanup; no disk persistence.                                                                                                    |
| 3.11      | Account/profile previews have no live reads. Future permitted private views require account/session scope; identity, authorization, balances, entitlements and financial actions must never rely on cached data as authority. |

No shared private cache or cache of credentials, tokens, payment instruments or secrets is introduced. The existing Worker cache is unchanged; mutable domain-specific TTLs and invalidation rules require the real service contracts and authorization model. See [ADR-009](../decisions/ADR-009-caching.md).

## Verification and remaining gates

Unit tests exercise legacy migration, strict schemas, audio/visual precedence, locale helpers, resource transitions and actual TanStack private-cache cancellation/removal. Browser checks exercise settings search, persisted reading and accessibility, media and resource states. Full localization extraction, real media and device permissions, authenticated service adapter integration, accessibility review and pinned hosted CI are still required. See the phase review for current test results.
