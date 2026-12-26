# ADR-003: Hybrid authentication

**Status:** Accepted architecture; implementation tracked separately.

## Context

Endless Codex shares a Cloudflare Worker backend between its React web application and Tauri desktop client. This decision is part of the approved Phase 2 architecture.

## Decision

Use secure HttpOnly session cookies with CSRF defense for web; desktop uses short-lived access tokens and rotating refresh tokens in native secure storage. Defaults: 15-minute access tokens, 30-day refresh tokens, revocation, multiple devices and logout-all. Use one trusted identity/session model. Phase 3.1 selects native email/password, Discord, Google and GitHub sign-in (ADR-023); provider protocols, secure linking, session controls and store requirements are later implementation decisions.

### Authentication library selection (November 30, 2026)

The owner selects Auth.js for the authentication foundation. Integrate `@auth/core` with the existing Hono Worker; evaluate the Hono integration and the Drizzle adapter against the pinned Worker runtime and existing D1 schema before selecting the exact adapter and versions. Do not add a separate Node server or Next.js. Reuse the canonical application user identity rather than creating a parallel user population.

Retain Google, Discord, GitHub and native email/password sign-in. Auth.js handles supported OAuth flows, but its Credentials provider requires JWT sessions and does not implement password persistence, registration, recovery or revocation. Before enabling that provider, design and test the server-owned credential lifecycle and an authoritative revocation/session check for protected requests. Do not treat a valid JWT alone as sufficient for logout-all or authorization. Preserve the existing HttpOnly web cookie, session-bound CSRF and native bearer/rotating-refresh-token requirements; native authorization-code exchange with PKCE and secure storage needs a separate design and platform tests.

Keep sign-in and registration release gates fail-closed until their backend dependencies are ready, with a server-enforced registration switch independent of existing-account sign-in. Never cache credentials, OAuth tokens, session validation, authorization or authoritative flag decisions in shared caches; return `Cache-Control: no-store` for authentication responses and clear account-scoped client caches on identity changes. Keep provider secrets environment-specific and server-only. Test account linking, verified-email policy, callback origin validation, CSRF, session expiry/revocation, abuse controls and account switching before release.

References: [Auth.js core](https://authjs.dev/reference/core), [Hono integration](https://hono.dev/examples/hono-authjs), [Drizzle adapter](https://authjs.dev/getting-started/adapters/drizzle), [Credentials constraints](https://authjs.dev/reference/core/providers/credentials), [Workers compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).

### Approved Phase 4.3 requirements (November 30, 2026)

- **Identity and linking:** One canonical account can link or unlink Google, Discord and native email/password credentials from account settings. Require an authenticated existing account and recent verification for changes; never merge accounts automatically based on matching email addresses. Always retain at least one usable sign-in method.
- **MFA and passwordless:** Support authenticator apps, passkeys and single-use recovery codes. MFA is optional for players and mandatory for administrators and privileged staff. Support passwordless passkey sign-in and single-use email magic links expiring after 15 minutes. Passwordless sign-in does not bypass privileged MFA requirements.
- **Verification and recovery:** Require a verified email before full account access. Use single-use password reset links expiring after 15 minutes; revoke existing sessions after a reset and clear associated private caches. Send security notifications on password, linked-provider and MFA changes.
- **Transactional email:** Use Resend with professional Endless Codex branded, responsive and accessible HTML and plain-text templates for verification, resets, welcome and security notifications, with subscription and support notifications later. Separate environment configurations, keep keys server-side and prevent duplicate delivery on retries. Essential security mail is not optional. `mail.endless-codex.com` is the proposed sending subdomain; actual DNS and sender configuration remain unverified.
- **Session and device management:** Owner approved a 24-hour absolute player and platform Owner web session; other privileged staff retain 15-minute sessions, and the native access/refresh and short-lived reauthentication rules remain unchanged. Provide a security dashboard with active sessions, device information, approximate sign-in locations, last activity, individual remote sign-out, logout-all and alerts for new-device sign-ins. Do not expose credentials. Minimize location and device data; retention and disclosure details remain to be specified.
- **Registration:** Public registration is the intended released behavior, independently gated from existing-account sign-in. Require bot protection, rate limiting, temporary lockouts after repeated failures and mandatory Terms of Service and Privacy Policy acceptance. Preserve existing legal eligibility requirements. Abuse thresholds and legal acceptance record details remain implementation decisions.
- **Native platforms:** Windows, Linux, macOS, Android and iOS use system-browser OAuth rather than embedded WebView provider login. Persist sessions across restarts with native secure storage and automatic renewal until expiry or revocation; preserve the existing 15-minute access-token and 30-day refresh-token defaults. Validate platform-specific secure return and exchange flows before activation.
- **Feature flags:** Independently gate registration, Google, Discord, GitHub, email/password, passkeys and magic links using the shared registry and authoritative server enforcement. Default unreleased methods to off. Prevent disabling the last available sign-in method in an active authentication environment and avoid stranding accounts. MFA enforcement, CSRF, revocation and essential security protections cannot be disabled by optional release switches.
- **Security auditing:** Record sign-in successes and failures, registration, recovery, provider linking and unlinking, MFA changes, session revocation, suspicious activity and lockouts. Keep durable account-specific audit records in D1, expose each player's own security history; external monitoring and telemetry are retired by owner decision. Never export passwords, tokens or recovery codes. Owner approved 90-day ordinary security history retention, with narrowly scoped legal holds. No credentials, IPs or provider subjects in account history. Retain security records in D1, not external monitoring. My Account discloses the 90-day ordinary retention and legal-hold exception; only the account owner may view the latest 100 events, with event type and time only. Development maintenance runs every ten minutes and removes at most 100 expired unheld events per pass. Phase 4.17 must reconcile account export, deletion and backup retention with scoped holds, including authorized placement/release, disclosure, and production policy approval. Keep production activation separate.
- **Step-up authentication:** Require recent reauthentication before password, email, provider or MFA changes, account deletion and sensitive administrative actions. Elevated authentication expires after five minutes; enforce it server-side, preserve mandatory privileged MFA and invalidate elevated state when its underlying session is revoked.

These are approved product and security requirements, not evidence of implemented integrations. The implementation must verify Auth.js adapter/session compatibility, credential and passkey lifecycles, the native exchange, abuse resistance, email delivery, audit retention and server-enforced permissions. Preserve no-store authentication responses and account-isolated memory caching; security decisions must not rely on stale client or shared cache values.

### Phase 4.16 transactional email scope

The owner approved Resend for support replies as well as account and billing notifications. Extend the approved Phase 4.3 templates and delivery safeguards to these categories; use authoritative account and verified billing events for recipient selection and notification content. Keep private support content out of public GitHub issues. Preserve essential security and legally required notices independently of optional feature gates. Sender domain verification, exact templates, delivery and bounce handling, retention and support reply transport remain implementation gates. See the Phase 4.16 roadmap and ADR-004.

## Consequences

Cookie and bearer credentials need distinct transport safeguards; never trust client identity headers. Desktop OAuth and credential exchange details remain to be designed.

## Implementation scope

Phase 2.7 has been reassigned to database foundation. Phase 6: authentication interfaces, fail-closed protected procedures, trusted identity/session implementation and CSRF defense. Phase 8: secure desktop integration. The accepted hybrid cookie/bearer decision is unchanged.

## December 24 provider scope update

The owner removed GitHub from the planned hosted sign-in providers. Google and Discord remain in scope together with email and password. Existing isolated GitHub fixtures remain regression evidence, not release authorization.
