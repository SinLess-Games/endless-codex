# ADR-014: Origin check now, CSRF tokens in Phase 2.7

**Status:** Accepted as a temporary guard. Session-bound CSRF tokens are not implemented.

## Context

ADR-003 calls for HttpOnly cookie sessions on the web, with CSRF defense, and for bearer tokens on desktop. Cookie authentication is not implemented. The guard that exists today is `csrfOriginGuard` in `src/worker/middleware/csrf-origin.ts`. Its own comments say it is not a substitute for session-bound tokens once cookies exist, and that cookie authentication must use stronger checks in Phase 2.7. That gap is tracked in [issue #4](https://github.com/SinLess-Games/endless-codex/issues/4).

## Decision

Keep an origin check on unsafe API methods until Phase 2.7. Safe methods are GET, HEAD, and OPTIONS, and they skip the guard.

- If `Sec-Fetch-Site` is `cross-site` and `Origin` is missing, or the origin is not one of `SUPPORTED_TAURI_ORIGINS` (`tauri://localhost`, `http://tauri.localhost`), respond 403. Packaged Tauri webviews are cross-site relative to the hosted API, so those two origins stay allowed.
- If `Origin` is present, allow `https://endless-codex.com`, the Tauri origins, and, only when the parsed environment is `development` or `test`, the request's own `http` or `https` origin on `localhost`, `127.0.0.1`, or `[::1]`. Any other origin is 403.
- If `Origin` is absent and `Sec-Fetch-Site` is not `cross-site`, call `next()`. The middleware treats that shape as a possible non-browser client.

Phase 2.7 adds session-bound CSRF tokens before cookie authentication is trusted. This ADR does not add those tokens.

## Consequences

A POST, PUT, PATCH, or DELETE with no `Origin` header still reaches the handler when fetch metadata does not say `cross-site`. `tests/unit/foundation/csrf-origin.test.ts` covers a foreign origin, a trusted origin, and a safe GET. It does not cover a missing `Origin`. Cookie sessions must not ship on this check alone. Issue #4 remains open until the token work, or a documented non-cookie exemption, lands.

## Implementation scope

The origin guard is on this branch. Tokens, cookie `SameSite`, and tests for a missing `Origin` belong to Phase 2.7 and issue #4.
