# ADR-018: Three UI surfaces and responsive navigation

**Status:** Accepted direction, November 28, 2026; Phase 3.2 initial semantic surfaces and shared controls implemented; Phase 3.3 public website, navigation and cinematic refinement locally verified; Phase 3.5 player shell implemented in an isolated local preview; Phase 3.7 fixed dashboard and optional onboarding locally verified; authenticated integration and administration layouts pending. Specific proposals remain identified in the [UI specification](../ui/phase-03-ui-specification.md).

## Context

The owner selected a cinematic celestial front page, a restrained internal experience and a professional admin console.

## Decision

Use shared React/Vite/Tailwind/Radix primitives with semantic tokens and separate public, player and admin style boundaries. Public pages use layered artwork and real controls. Player uses a collapsible sidebar, fixed responsive dashboard, no application-level tabs, and touch-first mobile bottom navigation. Admin is neutral and separately permission-protected. English initial localization with RTL-ready layouts; accessibility target WCAG 2.2 AA with presets and overrides.

## Consequences

Do not embed the mockup as a functional page or imply its placeholder numbers, third-party logos or unavailable functionality are real. No authentication boundary is provided by routing or hidden links.

## Implementation scope

3.2, 3.3, 3.5, 3.7, 3.10, 3.12, 3.14 and 3.15; route names and tokens are proposals in the UI specification. No runtime change in 3.1. See the [design system](../ui/design-system.md) for 3.2 implementation and verification and the [public website](../ui/public-website.md) for 3.3 implementation and limitations.
