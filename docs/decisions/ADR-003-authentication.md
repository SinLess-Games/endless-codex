# ADR-003: Hybrid authentication

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use secure HttpOnly session cookies with CSRF defense for web; desktop uses short-lived access tokens and rotating refresh tokens in native secure storage. Defaults: 15-minute access tokens, 30-day refresh tokens, revocation, multiple devices and logout-all. Use one trusted identity/session model. Phase 3.1 selects native email/password, Discord, Google and GitHub sign-in (ADR-023); provider protocols, secure linking, session controls and store requirements are later implementation decisions.

## Consequences

Cookie and bearer credentials need distinct transport safeguards; never trust client identity headers. Desktop OAuth and credential exchange details remain to be designed.

## Implementation scope

Phase 2.7 has been reassigned to database foundation. Phase 6: authentication interfaces, fail-closed protected procedures, trusted identity/session implementation and CSRF defense. Phase 8: secure desktop integration. The accepted hybrid cookie/bearer decision is unchanged.
