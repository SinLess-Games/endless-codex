# Phase 4.4 authorization

## Verified locally

- Migrations 0016–0019 add fixed staff assignments, scoped assistant grants and
  custom campaign roles, ownership offers, membership invitations, ordinary
  dispute records, and authorization audit records. Nothing seeds a platform
  Owner or requires a production migration for local tests.
- Role and membership mutations start at the D1 primary. The same transaction
  checks current identity, factor, membership and authority, records the
  change, and updates the affected records. A denial writes nothing, a database
  failure rolls the transaction back, and the next request sees a revocation.
- Platform Owner alone can assign or revoke one fixed non-owner staff role.
  Staff cannot self-promote, do not inherit campaign powers, and need a browser
  session issued with MFA after their latest role grant or change. OAuth cannot
  mint a single-factor staff session. Email codes in this preview prove email
  possession only. Native staff handoffs and existing native staff sessions
  fail closed until those clients can carry and verify the required MFA proof.
- The campaign owner can configure separate assistant grants or a custom role.
  An assistant cannot delegate, transfer ownership, target the owner for
  removal or remove another member with an assigned assistant/custom role.
  Invite/remove actions use current campaign grants. An invite is single-use,
  tied to the recipient, expires after 24 hours in the preview and does not add
  membership until accepted. Acceptance rechecks the inviter's current grant.
- A campaign transfer uses an offer valid for five minutes, with explicit
  confirmation and recent MFA from the existing owner and recipient. Both
  must be active members. Concurrent acceptance applies once. Incoming and
  outgoing owners lose old delegated assignments before the transfer commits.
- Campaign members can see their own effective role, audit history and ordinary
  disputes. The Dungeon Master can resolve disputes in their own campaign.
  Membership notices are visible to the affected account without including
  other members' identities or dispute text. Platform misconduct is not a
  campaign dispute workflow.
- The local web app at `/app` lists the signed-in user's campaigns and own
  characters, shows authorized inventory, and displays role, membership and
  transfer controls only when applicable. `/admin` shows the staff assignment
  form only to the authorized platform Owner. The two screens refresh on
  focus, after a change, on demand and while visible. A denied access check
  clears private data and controls. The standalone `/account/authorization-preview`
  remains available. All three use the application's mounted tRPC routes. They require a verified current browser
  session, the exact configured loopback origin, development/test mode, and
  `AUTH_PRODUCT_ROUTES_ENABLED=true`. The older isolated proof endpoints
  retain their separate `AUTH_AUTHORIZATION_PREVIEW_ENABLED` gate.
- `campaigns.list`, `campaigns.get`, `campaigns.access` and campaign history, disputes, offers
  and inbox apply membership/recipient scope on D1. `characters.listOwn`
  returns only the caller's active characters. `inventory.list` requires the
  character's owner, the campaign owner, or an active campaign inventory
  delegation, and never permits crossing campaign boundaries. List reads
  fetch the data and check the current session and scope in the same primary
  query. D1's current feature flags are evaluated in that query or in the
  mutation's audit guard, not in a cached client check.
- `campaigns.changeRole`, `campaigns.changeMembership` and
  `authorization.changeStaffRole` use the audited stores. Same-origin POST
  plus a purpose-specific, session-bound CSRF token protects mutations;
  sensitive actions require a fresh MFA-backed browser sign-in within five
  minutes. The product gate defaults off, is unavailable in staging and
  production, and does not accept native bearer credentials. API responses,
  including batches, are not cacheable.

## Remaining before release

1. Owner approved one fixed active staff role per account and Owner-only staff
   assignment/revocation. Platform Owner transfer/recovery is a separate,
   manually approved operator security procedure (ADR-004); no in-app path.
   The guarded single development Owner bootstrap is complete. A real transfer
   or recovery still requires its own authorization and verified atomic/audit
   procedure. Sensitive financial approval limits remain separate.
2. Approve audit/dispute retention and disclosure, especially for removed
   members and account deletion. The preview implements limited self-history,
   not export, permanent retention or administrator-wide browsing.
3. Connect roles to each real protected action as the campaign, billing,
   moderation, support, persistence and realtime services are built. The
   local product procedures cover campaign authorization, own character reads,
   scoped inventory reads, and staff assignment. Never treat a client-rendered
   role as a security boundary. For production
   data, implement account/campaign-scoped caches and revocation and verify
   affected data is cleared; audit major gameplay overrides in the same
   transaction as the authorized change.
4. Verify the Phase 4.3 staging authentication and device flows. Verify each
   released sign-in method, staff MFA, ownership recovery procedures still in
   scope, and permission revocation across clients. Run hosted migrations and
   release gates only after review; keep public sign-in and role mutations off
   until those checks pass.

## December 24: operator recovery rehearsal and staff directory

The platform Owner confirmed a single fixed role per account, Owner-only
staff assignments, and separately approved operator transfer/recovery.
No public or administrative Owner transfer endpoint exists.

Run the **synthetic-only** rehearsal with
`node --experimental-sqlite scripts/infrastructure/verify-owner-recovery.mjs`.
It uses an in-memory database and migrated schema: uniqueness, ordinary audit
refusal, missing approval/MFA, rollback, atomic sole-owner transition and
session revocation are checked. The rehearsal audit table is intentionally
not a live operator audit implementation. A real operation still requires
independent identity verification, an approved exact environment and target,
a verified backup, durable operator audit storage and a reviewed transaction;
do not execute the rehearsal against a remote database.

Sensitive billing adjustment approval is independently tested in the
billing reservation integration suite. The approved single/daily/monthly
limits in ADR-004 require a second distinct current authorized MFA-backed
administrator above any threshold. Refund and production activation remain
under their own release gates.

The private staff directory exposes verified target accounts only to the
current platform Owner. Assignment still requires fresh MFA, explicit
confirmation, server-side authorization, and a transactional audit; a
directory read grants no privileges.
