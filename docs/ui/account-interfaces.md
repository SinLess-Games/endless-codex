# Account, subscription and profile interfaces (3.11)

The isolated account preview is available at `/?preview=account` and inside player Settings. It does not mount an authenticated session or expose a public profile route.

- Identity: sign-in, registration and recovery requirement views; approved email/password, Discord, Google and GitHub providers remain disabled. No credentials are collected.
- Plans: permanent free tier, USD 9.99 monthly and USD 99.99 annual, with USD 19.89 annual savings. Current plan, renewal, payment and invoice states are unavailable. Subscription actions are disabled.
- Usage: independent daily/monthly allowance and reset fields; purchased AI credits and cosmetic currency are separate. No inferred balance, automatic purchase, conversion or client-authoritative ledger.
- Profile: private by default; explicit public simulation and opt-in section projection. The example has no real identity or campaign data. Spoiler preference is illustrative; server filtering is required. Visibility selections reset with the preview, and publication is disabled.
- Rewards: category selection for achievements, titles and badges, account progression, cosmetics and free seasonal rewards. The cosmetic catalog, ownership and purchase actions are unavailable; no paid battle pass or leaderboard.
- Security: verification, MFA, recovery, linked providers, devices, sessions, data export and deletion are represented as unavailable states and disabled actions.

The UI follows ADR-003, ADR-023, ADR-024 and the Phase 3 specification. Actual identity, age/agreements, privacy, profile publication, moderation, billing/store policies, entitlements, wallet accounting and progression are later service and legal gates. No public access, credential entry, real profile edits, payments, API mutations or persistent account data are implemented.

Tests cover approved prices, default-private allowlisted projection, auth requirements, disabled mutations, reward selection, profile reset and mobile reflow. The isolated browser suite blocks external requests.

## Release gates

Use the existing shared registry keys `registration`, `billing`, `aiCredits`, `cosmetics` and `publicProfiles`. Each controls its own corresponding preview surface independently; absent or disabled flags hide the corresponding controls and render an unavailable state. Basic account security, sign-in/recovery views and AI allowance readout remain separate. The flag-enabled preview still has no backend authorization, billing or publishing capability. The development fixtures inject simulated flags only; the production admin/API and authoritative flag reading remain deferred to the identity/authorization phase. No real flag values are changed. See [feature flags](../architecture/feature-flags.md).

Use `/?preview=account-flags-disabled` to exercise missing flags and `/?preview=account-profile-only` to exercise an independent public-profile release.
