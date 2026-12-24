# Phase 4.3: Authentication foundation

## Implemented locally

Migration `0003_auth_foundation.sql` adds identity metadata, external OAuth account identifiers, and browser session storage. All identity records reference the existing canonical application user. There is no parallel Auth.js user table. Existing gameplay users are not backfilled, modified, or merged.

The private browser session store creates high-entropy tokens and saves only SHA-256 digests. Lookup enforces an absolute expiration and revocation, reads from the D1 primary, and returns no token. Single-session and account-level browser revocation are available to future trusted callers. Session storage does not by itself establish identity. The Auth.js preview on top of it uses existing verified and linked accounts only, with a 24-hour absolute player browser session. Privileged staff sessions remain limited to 15 minutes.

The local Worker/D1 integration tests cover migration compatibility, canonical identity, unique provider-account ownership, session digest storage, expiration, and account-isolated revocation. No hosted migrations were applied and no provider or feature flag was activated.

The pinned Auth.js Core integration is loopback-only in development and test. It requires the explicit local gate and an authoritative D1 release flag for each configured OAuth provider. It cannot create users or link OAuth accounts. Tests complete a simulated GitHub sign-in and logout, reject a different provider identity with the same email, and verify the production route stays closed. No real provider callbacks were exercised.

Migration `0004_auth_action_tokens.sql` adds private, hashed, 15-minute single-use tokens for verification, password reset, and magic sign-in. A token is scoped to its original email and purpose. The verification service can consume a token and mark its matching address verified in one D1 batch. A disabled-by-default, loopback-only JSON POST preview exposes this operation for local integration tests. It requires the exact browser origin and does not consume tokens on GET. Recovery and magic sign-in must still couple token redemption to the protected action.

A server-only Resend delivery adapter builds plain-text and accessible HTML messages with retry-safe idempotency keys. The sender is environment-configured; callback URLs are restricted to approved project origins and use fragments so tokens are not sent in a GET. It is not yet wired into public account flows. The `endless-codex.com` sender is verified in Resend after removing one stale duplicate DKIM record. No application API key is configured in the local environment. A one-time owner-approved live delivery test from the project domain was reported as delivered by Resend and independently confirmed in the Gmail inbox. This verified domain delivery, not application-triggered email. Use separate, domain-restricted sending keys stored as environment secrets. Do not place keys, mail recipients, message IDs, or verification tokens in source.

## Next integration gate

- Run the bundled Worker preview with the pinned runtime, then verify real provider callback and token policies in an explicitly approved test environment. Keep the existing-account adapter restricted until guarded registration and user-initiated linking are implemented.
- Keep OAuth providers and public registration off until independent server-side gates, verified account linking, provider callback handling, session-bound CSRF, and fail-closed session checks are tested. Do not persist upstream OAuth tokens unless a separate product need and secure storage design are approved.
- Before exposing logout-all and password-reset flows, coordinate revocation with concurrent session issuance and the future native refresh-token store. Browser revocation is not native revocation.
- Verify credentials, MFA, passkeys, recovery, transactional email, native PKCE and release controls separately. No real secrets are needed to run the storage tests.

References: [ADR-003](../decisions/ADR-003-authentication.md), [Auth.js Core](https://authjs.dev/reference/core), [Hono Auth.js example](https://hono.dev/examples/hono-authjs), and [Cloudflare D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/).

The branded Resend account template remains an unpublished draft. An authorized HTML preview reached the owner’s inbox; it contained only a homepage link and was not triggered by an application registration.

## Registration and password reset preview

Migration `0005_auth_credentials.sql` adds versioned salted password credentials and registration legal acceptance. Registration requires the exact configured Terms and Privacy versions plus affirmative age attestation; successful registration creates one canonical user without verifying the address or creating a session. Password reset claims a valid action token, replaces the stored hash, revokes all existing browser sessions and invalidates other pending reset and magic-link tokens in one D1 batch.

The loopback-only JSON POST previews for registration and reset require the explicit local credential preview switch, an exact same-origin browser request, and their authoritative D1 feature flags. Registration uses only the recipient saved to the new D1 account. Live app sending needs a domain-restricted key, an environment sender and a verified app origin. The local Chromium end-to-end suite uses isolated D1, a synthetic GitHub provider and synthetic Resend delivery; it sends no email and uses no production credentials.

The bundled Worker and Chromium passed the local registration gates, synthetic verification delivery, verification redemption, reset replay rejection, and prelinked GitHub sign-in/sign-out on 2026-12-03. Workers uses manual redirect handling for the email API and rejects any redirect instead of forwarding its sending credentials. This does not verify an application-triggered live email send.

The private password first-factor check requires a verified identity, uses a dummy hash for unknown accounts, and returns a credential revision without creating a session. Before wiring it into a route, enforce admission before the KDF, require MFA where applicable, and condition final session creation on that same credential revision.

The versioned scrypt profile uses N=32768, r=8, p=3, in accordance with the [OWASP scrypt guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). The [Worker runtime supports Node crypto](https://developers.cloudflare.com/workers/runtime-apis/nodejs/crypto/); measure actual Worker CPU on an approved test environment before release, and do not weaken the hashing cost to fit a plan. Public registration still needs authoritative bot admission and account-level throttles, a resend/recovery request path with uniform responses, approved production legal versions and a delivery failure policy. Native revocation, passkeys, MFA, and full account security UX are not part of this slice.

## Authenticator factor foundation

The local authenticator helper implements [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238) with a 20-byte seed, a six-digit code, and one adjacent 30-second window in either direction. It only returns a candidate step and never creates a session. Its companion envelope uses Worker [Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) to encrypt the seed with AES-256-GCM and authenticate the account, factor, and key version. Migration `0006_auth_totp.sql` stores only the sealed seed, confirms enrollment using one code, and advances the last accepted step conditionally so concurrent attempts cannot reuse it. A verified account cannot overwrite an active factor through enrollment. Migration `0007_auth_totp_challenges.sql` adds five-minute challenges tied to the initiating browser and the current password revision. The challenge can mint a browser session only in the same D1 transaction that accepts the authenticator step. A password reset invalidates pending challenges and revokes already-issued browser sessions.

No application MFA route, live key, or hosted migration is enabled. Before exposing MFA, verify enrollment reauthentication and cancellation, add request/attempt limits and expiration cleanup, enforce staff MFA across all sign-in paths, and support key rotation and account recovery. The synthetic browser fixture is not a deployed Worker entry point.

## Recovery codes

Migration `0008_auth_recovery_codes.sql` stores only digests of ten 128-bit recovery codes. Successful sign-in with an authenticator (not a recovery code) can rotate the set for five minutes on that same active session and factor. Rotation invalidates every unused older code. Redemption requires the current password, the same initiating browser, and an active factor; it consumes the challenge and recovery code in the same transaction that creates the session. A recovery session cannot generate new recovery codes. The local Worker, D1, and Chromium test covers simultaneous redemption and rejection on a fresh challenge after use. No application recovery-code endpoint is exposed.

## Account-level admission

Migration `0009_auth_admission.sql` adds bounded, primary-written attempt buckets. Scope and identity are HMAC-separated using an environment-owned key; raw emails and account identifiers are not stored. Concurrent requests cannot exceed a bucket's cap, and a cleanup operation can remove expired rows in bounded batches. This does not replace an edge limit, bot admission, or provider-side controls. Route integration still needs a canonical subject for both known and unknown addresses, identical externally visible rejections, attempt checks before password derivation or lookup side effects, a fail-closed key, and an approved retention/cleanup schedule. The local counters are not enabled on public auth routes.

## Password-reset request preview

The reset-request preview is loopback-only and disabled by default. It requires the authoritative email/password flag, exact same-origin JSON POST, an admission key, and a runtime able to defer work. Unknown, ineligible, over-limit, and eligible addresses get the same accepted response. The background processor canonicalizes the email, applies one account limit, and atomically selects a verified identity with a stored password before it issues the 15-minute token. The local bundled Worker and Chromium verified the generic response and completed a one-time reset from synthetic Resend delivery. Public use still needs bot admission, a durable delivery policy, sanitized operational visibility, and real provider verification.

## Native authorization-code foundation

Migration `0010_auth_native_grants.sql` stores only hashes of two-minute native authorization codes. An eligible browser session can sponsor a code bound to a specific public client, registered redirect, and [RFC 7636 S256 challenge](https://www.rfc-editor.org/rfc/rfc7636); the store accepts no plain downgrade. Wrong verifier or redirect does not consume a code, and revoked browser sessions cannot complete previously issued codes. Migration `0011_auth_native_sessions.sql` exchanges that code atomically for a native family, storing only bearer and refresh token digests. Access lasts up to 15 minutes; the refresh family expires at 30 days and rotation cannot extend it. A reused refresh token revokes the entire family, so the native client must serialize refresh and handle a lost response by reauthenticating rather than retrying an already spent token. Password reset revokes native families and browser sessions in the same D1 transaction. Neither token family can bypass origin, identity, and role checks on application endpoints. No native provider callbacks or OS secure storage are configured; the app-facing flow still needs an explicit redirect registry, system-browser callbacks under [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252), account/role security checks, and platform tests.

The pure native callback parser requires the exact receiver URI, one code, the original state, and the configured HTTPS issuer ([RFC 9207](https://www.rfc-editor.org/rfc/rfc9207)). It rejects duplicate parameters, token-in-URL responses and wrong loopback ports. This does not bind a local socket or install a mobile app link; the native shell must create and consume pending state once per system-browser flow.

## Email passcode preview

The approved six-digit email sign-in code is separate from existing verification and password-reset links. Migration `0012_auth_email_codes.sql` binds a code to an HttpOnly browser challenge and the current verified email address. Codes are sent only in a branded message body, remain valid for ten minutes, and allow five guesses. A keyed MAC protects the low-entropy code in D1. One primary write charges each attempt and consumes a match, so the same code cannot prove possession twice. A password reset invalidates outstanding email sign-in codes.

The loopback-only request and verify routes are disabled by default and require the authoritative `authEmailCode` release flag, same-origin JSON, separate 32-byte HMAC and account admission keys, and configured synthetic or otherwise approved Resend delivery. Requests return a uniform accepted response; per-contact work is deferred. Requests are limited per normalized address. Successful verification proves email possession but deliberately returns no account identifier or session. It is not an MFA factor for staff. Before release, enforce device and edge abuse controls, add a durable delivery/retry and cleanup policy, wire verified possession to the role-aware sign-in and MFA flow, and validate real sending and UI without weakening existing authentication requirements.

## Secure provider connections

Migration `0015_auth_account_connections.sql` adds five-minute, one-use link intents and a local audit event for each successful link. The loopback preview requires an existing active browser session, its connection-specific CSRF proof, recent password verification, the authoritative account-linking and provider flags, and a configured provider. Auth.js handles provider PKCE and state (plus Google OIDC nonce); the intent is bound independently to that same OAuth state, provider, browser session, canonical user, and credential revision. The callback stores only the provider's stable subject against the initiating account. It never merges by email, transfers an already linked subject, retains provider tokens, or creates another session.

The browser suite uses synthetic GitHub, Discord, and Google OAuth/OIDC exchanges and no outbound access. Real provider credentials, production callback URLs, unlink UI, security change notifications, audit retention, and privileged actor policies still need review and verification before activation.

### Auth.js provider environment entries

Use the Worker's ignored `.dev.vars` file for local credentials and the selected Worker's secret bindings for hosted credentials. Do not put provider secrets in Vite's `.env` or a `VITE_*` variable. Auth.js reads these pairs:

| Provider | OAuth client ID   | OAuth client secret   | Browser callback path           |
| -------- | ----------------- | --------------------- | ------------------------------- |
| Discord  | `AUTH_DISCORD_ID` | `AUTH_DISCORD_SECRET` | `/api/v1/auth/callback/discord` |
| Google   | `AUTH_GOOGLE_ID`  | `AUTH_GOOGLE_SECRET`  | `/api/v1/auth/callback/google`  |
| GitHub   | `AUTH_GITHUB_ID`  | `AUTH_GITHUB_SECRET`  | `/api/v1/auth/callback/github`  |

Discovery of an existing sign-in connection does not supply an OAuth client credential. Set a separate server-only `AUTH_SECRET` and an exact `AUTH_OAUTH_PREVIEW_ORIGIN` on loopback for local preview. Register the exact corresponding origin and callback path in each provider's developer settings. The environment gate and corresponding D1 flags stay disabled unless explicitly enabled for testing. This configuration does not turn on public or production sign-in.

## Local account security screens

- `/account/authenticator-preview`: only a verified browser session with fresh password and its session-specific CSRF proof can start setup. An independently decoded QR and matching manual key use standard 6-digit, 30-second TOTP. Confirmation requires a real authenticator code from the same browser and password revision; the application revokes earlier web and native sessions on enrollment. Neither the QR data nor setup key is sent to an external image service.
- `/account/passkey-preview`: WebAuthn registration requires a verified browser account, fresh password, exact relying party and session-bound CSRF. Enrollment activates only after a separate, signed assertion. Sign-in accepts a one-time verified passkey first factor, then requires the browser-bound MFA challenge before issuing a session. This does not decide future staff or player release policy.
- `/account/connections-preview`: lists only the caller’s provider names. Linking and unlinking require fresh password and scoped CSRF; unlink fails closed without a separately usable password-plus-authenticator fallback, consumes stale same-provider link attempts, and writes its audit in the same D1 transaction.
- `/account/sessions-preview`: lists the caller’s active browser and native sessions without tokens, email addresses, or location data. Fresh password and scoped CSRF are required for revoke-one or revoke-all. Logging out everywhere atomically revokes web sessions and native token families, and the current browser cookie is cleared.

All screens and APIs are loopback previews, not production settings. Configure the appropriate preview environment switches and authoritative D1 flags only in isolated tests; use distinct random 32-byte keys for admission, TOTP encryption, and email code verification. Do not store them in tracked files. End-to-end coverage is under `pnpm test:auth:e2e`; the browser tests never send real email or reach Google, GitHub, or Discord.

### Release blockers

The intended Cloudflare application endpoint, real provider app credentials and exact callback URLs, application-triggered Resend delivery, native secure storage/system-browser callback tests on each target, user-facing security notices and audit retention, and role-authoritative staff MFA are not established by these previews. Do not enable public sign-in or claim an OAuth or email production connection based on a simulated browser run.

## Linux desktop browser sign-in preview

The debug Linux Tauri app can start system-browser sign-in when its WebView and
Worker are both on `http://localhost:5173`. Enable the preview only in ignored
local variables with `AUTH_NATIVE_SIGN_IN_PREVIEW_ENABLED=true`; the local
email/password flag must already be enabled. Start the app using its Tauri dev
command and choose **Sign in with your browser**. If the browser has no active
Endless Codex session, sign in there first, then return to the confirmation tab.

The Rust bridge opens only the exact local authorization endpoint and listens
on an ephemeral IPv4 loopback port. The browser must confirm the handoff; the
returned code is bound to the local receiver, the pending request and its PKCE
verifier. The app holds only the short-lived access credential in memory. This
debug preview does not activate native sync, refresh, or device rollout.

Android is not enabled by this preview. The signed test app must declare the
exact HTTPS callback as a verified App Link. The same host must serve Digital
Asset Links for that specific app ID and signing certificate, including the
separate debug app ID if used. Verify association and state-bound delivery on
an installed APK before enabling an Android exchange or publishing anything.
See the [Android App Links verification guide](https://developer.android.com/training/app-links/verify-applinks).

The Android configuration requests auto-verification for one exact HTTPS path.
Tauri routes matching callbacks to the main window, where the client checks its
in-memory sign-in attempt before exchanging a code. The Android UI is gated at
build time by `VITE_ANDROID_SIGN_IN_PREVIEW=true` and at runtime by a hosted
capabilities response. Do not enable the build flag for a public release until a
signed staging APK and the actual hosted exchange are verified together.

The isolated Android x86_64 emulator smoke test passed with an in-memory D1
fixture, a synthetic web session and an explicit Android callback intent. It
opened the system browser, ignored mismatched state, redeemed the valid code
once, and showed a signed-in session in the app. This does not verify the
public HTTPS App Link or hosted authentication.

## Hosted development preview boundary

The authentication-only preview routes now support a separate, disabled-by-default hosted development mode. Enablement requires the exact development HTTPS origin, an explicit Worker-only opt-in, a valid signed Cloudflare Access assertion scoped to the development application, and the existing route-specific feature flags and secrets. The UI advertises the authentication preview only after an authorized, no-store capability response. Production, staging and arbitrary hosts cannot activate it. This Access assertion does not mint an application session, and staff MFA, application session revocation, CSRF, and account-level admission remain independent.

Other application and administrative previews remain loopback-only. Before enabling the hosted flow, verify an isolated development account, secure environment-specific credentials, the provider's exact callback registration, email delivery configuration, and the reviewed feature flags. Do not activate production or reuse production credentials. The email-code preview still proves possession only; it does not grant a session. Monitoring and external telemetry remain retired.
