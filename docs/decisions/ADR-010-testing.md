# ADR-010: Automated quality gates

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use TypeScript, ESLint, Prettier, Vitest, Cloudflare Worker integration tests, Playwright, Cargo tests, GitHub Actions and security scanning where appropriate. Test new behavior and regressions, isolate fixtures, mock external AI, never use real credentials or production data. Required checks block merging; deployment never automatic. Initial statement/function/line coverage 80%, branch 75%; longer term 90/90/90/85; critical auth, game and billing logic target 95% then 100%.

## Consequences

Coverage is not proof of correctness. Test security boundaries and behavioral outcomes. CI and branch protection changes must be reviewed; no production side effects.

## Implementation scope

2.1: focused shared/config tests. 2.9: backend checks and coverage. Phase 4: comprehensive test and CI infrastructure.
