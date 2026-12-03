# ADR-021: System-aware online gameplay presentation

**Status:** Accepted direction, November 28, 2026; Initial isolated UI previews implemented; authoritative integration and remaining acceptance requirements pending. Specific proposals remain identified in the [UI specification](../ui/phase-03-ui-specification.md).

## Context

Multiple campaigns/characters, three character and DM control styles, Quick Start/Advanced, three character creation and combat modes, and hybrid narrative interaction are approved.

## Decision

Use system-defined sheets and rules-aware interfaces, no systemless mode or user-designed sheet formulas/layouts. A character belongs to exactly one campaign (ADR-016). Freeform, optional suggested, mechanical and voice actions use typed validated commands; interactive rich text must be safe structured data, not executable AI output. Server determines authoritative results, saves, dice and permissions; cosmetic animations never determine mechanics. Online-only gameplay, no offline save/sync. Phase 4.6 approves server-authoritative automatic saves, named manual and automatic checkpoints, and reversible campaign-scoped restoration under ADR-016; general campaign branching remains deferred.

## Consequences

Phase 3 prototypes cannot claim real AI, rules enforcement, multiplayer or persistence; explicitly isolate fixtures and indicate unavailable states. Show last confirmed save and actionable network errors. Map editor is approved later work; encyclopedia/knowledge graph and homebrew editor deferred.

## Implementation scope

3.8–3.10 and 3.15 UI layouts and contracts only; later domain phases implement engines, storage and media. See ADR-008, ADR-009, ADR-011, ADR-016.

See [Phase 3 implementation and review](../ui/phase-03-final-review.md) for verified scope and outstanding requirements.
