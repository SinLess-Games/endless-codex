# ADR-010: Automated quality gates

**Status:** Accepted architecture; initial coverage and local quality gates implemented in Phase 2.10. Hosted and latest-head CI verification remain separate.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use TypeScript, ESLint, Prettier, Vitest, Cloudflare Worker integration tests, Playwright, Cargo tests, GitHub Actions and security scanning where appropriate. Test new behavior and regressions, isolate fixtures, mock external AI, never use real credentials or production data. Required checks block merging; deployment never automatic. Initial statement/function/line coverage 80%, branch 75%; longer term 90/90/90/85; critical auth, game and billing logic target 95% then 100%.

### Phase 4.11 vulnerability management (approved November 30, 2026)

Maintain regular reviewed dependency updates and vulnerability management, using existing repository automation and security gates where appropriate. Review advisories for application, Worker, native and build dependencies; assess actual exposure and prioritize fixes by severity and exploitability. Require relevant regression and security tests for updates, preserve pinned toolchains and reviewed lockfiles, and do not automatically merge or deploy unverified changes. Preserve private vulnerability disclosure under the repository security policy. Update cadence, scan coverage, exception handling and remediation ownership remain implementation decisions.

### Phase 4 coverage floor (approved December 5, 2026)

Require at least 85% globally for statements, functions, lines and branches in the existing foundation coverage scope. This supersedes the initial thresholds without removing covered modules or lowering the longer-term critical-path targets. PR and release checks must fail if any metric is below the floor. Browser rendering and native Rust retain their separate verification gates.

## Consequences

Coverage is not proof of correctness. Test security boundaries and behavioral outcomes. CI and branch protection changes must be reviewed; no production side effects.

## Implementation scope

2.1: focused shared/config tests. 2.10: automated coverage and integration gates. Phase 4: broader infrastructure and future application-feature coverage. The initial V8 coverage gate includes all Worker/shared TypeScript and frontend observability/typed API transport; rendered React and native Rust behavior are checked separately. No thresholds are reduced. Native tests on PRs compile/test the shell contract without building installers; release-only packaging remains unchanged. See the Phase 2 quality runbook.
