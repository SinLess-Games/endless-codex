# ADR-014: Origin check now, CSRF tokens in Phase 2.7

**Status:** Accepted as a temporary guard. Session-bound CSRF tokens are not implemented.

## Context

ADR-003 calls for HttpOnly cookie sessions on the web, with CSRF defense, and for bearer tokens on desktop. Cookie authentication is not implemented. The guard is `csrfOriginGuard` in `src/worker/middleware/csrf-origin.ts`. Commit `90a4887` closes the hole where an unsafe API request with no `Origin` header continued. The file comments still say this is not a substitute for session-bound tokens. Phase 2.7 tokens and `SameSite` cookies remain tracked in [issue #4](https://github.com/SinLess-Games/endless-codex/issues/4).

## Decision

GET, HEAD, and OPTIONS skip the guard, including when `Origin` is missing. Every other method on an API path needs a positive same-origin or allowlisted-origin signal. The literal `Origin` value `null` is never trusted.

The allowlist is `https://endless-codex.com`, `tauri://localhost`, and `http://tauri.localhost`. In `development` and `test` only, the request's own `http` or `https` origin on `localhost`, `127.0.0.1`, or `[::1]` is added. `Sec-Fetch-Site: cross-site` passes only when the candidate origin is one of the two Tauri origins. `same-site` is not treated as same-origin.

- If `Origin` is present, it is authoritative. It must be on the allowlist and it must pass the cross-site rule. Otherwise the response is 403.
- If `Origin` is absent and `Referer` is present, that `Referer` must parse to an allowlisted origin. Userinfo, an unparseable value, or a `tauri:` URL other than `tauri://localhost` is 403, even when `Sec-Fetch-Site` is `same-origin`, because the headers would disagree.
- If `Origin` is absent and `Sec-Fetch-Site` is `same-origin`, the request continues.
- If `Origin` is absent and fetch metadata is not `same-origin`, a `Referer` whose origin is allowlisted is accepted, including a cross-site Tauri `Referer`. Any other unsafe request is 403.

There is no missing-`Origin` exemption for curl or other non-browser clients. Those clients can forge `Origin` and `Sec-Fetch-Site`, which is outside this browser check. Phase 2.7 still adds session-bound CSRF tokens before cookie authentication is trusted. Bearer clients can be exempted then because they do not rely on ambient cookies.

## Consequences

A POST, PUT, PATCH, or DELETE with no `Origin` is rejected unless `Sec-Fetch-Site` is `same-origin` or the `Referer` is allowlisted under the cross-site rule above. `tests/unit/foundation/csrf-origin.test.ts` covers a missing `Origin`, same-origin metadata, `same-site` rejection, a foreign `Referer`, a Tauri `Referer`, the opaque `null` origin, and safe methods. Cookie sessions must not ship on this check alone. Issue #4 stays open for the token work.

## Implementation scope

The origin and `Referer` guard, and the tests added in `90a4887`, are on this branch. Tokens and cookie `SameSite` belong to Phase 2.7 and issue #4.
