# ADR-019: Validated personal themes and accessibility

**Status:** Accepted direction, November 28, 2026; Phase 3.2 token boundaries and accessibility styling implemented; theme engine pending. Specific proposals remain identified in the [UI specification](../ui/phase-03-ui-specification.md).

## Context

User-created colors, fonts and backgrounds are approved; no community theme marketplace.

## Decision

Use bounded, versioned data-only theme definitions and semantic CSS token mapping, local previews, personal import/export and reset. No executable theme code, unrestricted CSS/HTML or unsafe resource URLs. Separate accessibility settings and motion/contrast overrides from decorative theme and automatic performance settings. Private account synchronization is a future authenticated feature.

## Consequences

Validate inputs and decoded assets, font rights, safe fallback and contrast; local preference storage is not campaign persistence. Accessibility overrides effects. Do not change CSP or native permissions without review. No public theme distribution.

## Implementation scope

3.2, 3.4, 3.10 and 3.15; see the [design system](../ui/design-system.md) for initial tokens and accessibility overrides. Theme schema, font uploads, storage limits and migration details remain pending.
