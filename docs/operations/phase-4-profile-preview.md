# Phase 4.5 local profile and preferences preview

From the project root, apply the reviewed migration to the local development
database only:

```sh
pnpm exec wrangler d1 migrations apply DB --local --env dev
```

Set `AUTH_ACCOUNT_PROFILE_PREVIEW_ENABLED=true` in the ignored local
`.dev.vars` file, or in `.dev.vars.dev` if that file supplies your local
settings. The preview also needs the existing loopback auth origin and enabled
email/password flag. It does not accept hosted origins.

Sign in to a verified account. In Connected accounts, choose **Edit profile and
preferences**. The account screens and workspace apply the saved high contrast,
reduced motion, low stimulation, and base text size. Reading width, spacing,
and captions can be saved but are not yet connected to gameplay. The browser
does not put these account values in local storage.

The editor is private. Saving a field's visibility preference never publishes
that field in this preview. Production, native synchronization, account
blocking, data export, and account deletion are not enabled by these changes.

## Native sync readiness

The Worker has private native preference read/write methods backed by the same
account record and defaults as the web editor. Server-side partial writes merge
at the database; the client cannot choose the target account or a write timestamp.
Native sync is not exposed over HTTP yet. An installed client needs a verified
sign-in handoff and token lifecycle before a route can be enabled. Native
preference access fails closed for staff and authenticator-enrolled accounts
until the native session can prove the required MFA.

Usernames are separate from display names. The local editor normalizes them to
lowercase, requires 3–24 ASCII letters, digits or underscores starting with a
letter, and rejects reserved names. A database unique index applies even when
two accounts try to claim the same username. Existing accounts are not assigned
one automatically, and the preview does not expose usernames publicly or use
them for authentication.

## Hosted development sync candidate

Web, Android, and desktop can use one synthetic D1 account derived from the
verified Cloudflare Access subject. The browser editor is
`/account/dev-preferences`; native clients use their session access token.
The hosted sync flag remains off. Before enabling it, verify the dev-only
native preferences path is reachable to the app while the browser editor and
approval stay behind Access, then exercise one account in all three clients.
Do not move real account data or grant staff privileges to the test account.

## Profile media and the purchase sandbox

`PROFILE_MEDIA` points to the environment's private media bucket, not a
Terraform-state bucket. Catalog artwork is versioned under
`profiles/catalog/v1/pictures/`, `profiles/catalog/v1/frames/`, and
`profiles/catalog/v1/banners/`. Private, account-scoped uploads use
`profiles/uploads/v1/pictures/` and equipped selections use
`profiles/private/v1/`. The Worker accepts only a signed-in account's own
upload, sanitizes static PNG data, and never makes the bucket public.

An account has one upload object. A valid new upload replaces the existing
object without creating a second file. A rejected upload leaves the current
picture and equipped selection unchanged.

Run `pnpm db:migrate` and `pnpm seed:profile-media:local` to prepare the local
preview. The local-only purchase switch opens a 50-test-credit sandbox wallet;
its receipts are not payment entitlements. Real purchases and public user
uploads remain disabled. Do not reuse the sandbox tables for live billing.

## Reading, language, and built-in themes

The local account editor saves reading width, spacing, typeface and direction
alongside accessibility options. The signed-in campaign workspace uses these
values for reading content, without constraining forms and navigation. The
story and history components use the same presentation values when mounted
with authenticated account preferences.

Display language and date/number format are separate. English and Spanish
labels exist for these account settings and parts of the reader and workspace;
untranslated screens and player-created content are not translated. The
caption preference makes the text transcript the default in the History
preview when no explicit tab was requested. The preview has no audio or
video caption track, and the preference never hides transcript access.

Signed-in players can select a built-in theme, or keep the device default.
Custom theme files and local font names are not uploaded or synchronized.
Native preference screens can read/write the same account fields when the
server supports them; older hosted development builds retain the basic
controls. No hosted rollout or installed-device verification is implied.

## Shared profiles and blocking

The local shared-profile route is `/players/<username>`. It needs the local
preview switch and the `publicProfiles` feature flag. It is not an anonymous
directory: visitors must be signed in, and accounts start private. A player
must opt in and independently share display name, biography, pronouns, and
each catalog media slot. Personal uploads are not eligible for sharing.

Blocking hides both profiles from one another and applies to direct profile
and catalog media requests. The private block list shows the username saved
at the time of the block; subsequent renames do not reveal a new private
username. Unblocking uses an opaque blocker-owned record ID. These controls do
not change campaign membership or apply to other communication surfaces.

## Private account export

The local account export produces a versioned JSON package covering the
player's account, profile and privacy settings, preferences, private profile
picture, personal character and campaign records, consent history, safe
sign-in metadata, and cosmetic sandbox activity. It deliberately uses
explicit field lists rather than exporting raw database rows. Passwords,
tokens, factor secrets, provider identifiers, other players' private data,
and confidential moderation notes are not included.

Every request and download requires the current password, or a verified
sign-in in the last five minutes if the account does not have a password.
Downloads use a signed-in, same-origin POST with CSRF verification; the file
is never public. The account can check its own export status after leaving
the page, without repeating fresh proof until downloading. Each background
attempt reads account-scoped pages and writes a private JSON file, using
multipart storage when needed. It only publishes the download after the
complete file is present. Files expire 24 hours after upload.

The preview still has bounded Worker resource limits: 500 rows per query,
40 data pages across all export categories, and 32 MiB per file. If the
job exceeds a limit, no partial download is published. The export reflects
records as the background job reads them, rather than a cross-service
transaction snapshot. Only one current job is allowed per account.
Failed infrastructure attempts retry with backoff and a new private object
key; deleting an account also removes its job files. Before release, verify
the source inventory against all live services and confirm production
retention and the processing budget.

Run `pnpm db:migrate` for the local job table. The existing local export
preview flag allows a request to start background work. Returning to the
account screen can resume eligible work. To exercise the independent retry
handler locally, start Wrangler with `--test-scheduled` and call
`/cdn-cgi/handler/scheduled?cron=*/10%20*%20*%20*%20*` on its loopback address.
Hosted Worker cron and the interactive hosted export are not enabled.
Configure the retry trigger only when rolling out hosted exports.

Development uses a bucket lifecycle rule on `profiles/exports/v1/` in
`endless-codex-assets-dev`. New files age from their own upload, not from any
previous generation at the same key. Download access ends at the exact
24-hour cutoff regardless of when R2 physically removes the object. R2
normally removes eligible objects within another 24 hours. The rule does not
touch profile pictures, catalog assets, saved cosmetics or Terraform state.
It retains the bucket's existing multipart upload cleanup.

Check the rule with
`node scripts/infrastructure/configure-dev-export-retention.mjs --check`.
To restore it in development, use `--apply` with the dev-scoped token kept in
the ignored infrastructure environment file. The command cannot target
production. The pinned Terraform provider does not support importing this
lifecycle configuration; do not let another tool replace its rules.

## Account deletion recovery preview

The deletion preview requires an active verified session, fresh proof, and
explicit confirmation. A shared-campaign owner must transfer that campaign
first; active staff accounts cannot use self-service deletion. Scheduling
immediately revokes browser and native sessions and blocks new sessions.
The one-time recovery code can cancel a request until the 30-day cutoff,
but cannot sign the player in or restore old sessions.

### Permanent cleanup (local test only)

An internal cleanup routine can process an exact, uncancelled request at or
after the deadline. It rechecks shared-campaign ownership and active staff
roles inside the same database transaction that deletes the account. Private
campaigns and private records are removed. Retained shared campaign history
uses anonymous actor labels; shared character and inventory records remain
under an inert identity with no credentials or roles. The routine redacts
personal character names and affected free-text audit or dispute fields.

The database transaction also stages the exact private R2 upload, loadout and
export keys. A separate retryable step removes those objects and clears the
job. It never deletes catalog objects or scans the entire bucket.

There is no cron, HTTP endpoint or hosted enablement for permanent cleanup.
Before enabling it, review retention and moderation exceptions, handling for
blocked campaign transfers, coverage for new data stores, operational retry
alerts, and backup and external processor reconciliation. Restoring a backup
must not resurrect a purged account or its credentials. Export expiration in development operates independently of account deletion.

## Hosted development smoke test

After reviewing and applying the pending **development-only** migrations and
building the dev Worker, run
`node scripts/infrastructure/verify-dev-profile-export.mjs --run` from the
repository. The runner uses the built Worker on a loopback port with real
development D1 and R2 bindings. It checks or seeds the six intended catalog
assets, exercises sandbox cosmetics, privacy, and export with synthetic
accounts, then removes only its temporary account records and private files.
Run one test at a time: the fixture temporarily supplies missing opt-in
database flags and removes its own changes on exit. No real purchases or
production resources are involved.

The test does not change Cloudflare Access or enable interactive profile,
export or permanent deletion routes on the hosted hostname. A direct
authenticated browser test on that hostname is a separate release check.

## December 24 protected development verification

The signed Access gate now permits explicitly opted-in, exact development-origin
profile editing and selected-field sharing with an active application session.
Defaults remain private; production and hosted sandbox purchases remain disabled.
An isolated remote D1 rehearsal with the deployed web bundle and live Android
and desktop preference endpoints confirmed partial updates merge across clients,
wrong-client and revoked tokens fail, and other accounts stay isolated. Temporary
accounts and sessions were removed. Installed native-client UI verification is
separate; the legacy native response exposes only its original seven fields.

The private export route uses the same signed development Access gate plus its
existing session, CSRF and fresh password/sign-in requirements. The account
editor advertises export only when explicitly enabled; hosted deletion remains
hidden. An isolated candidate-bundle rehearsal with real development D1 and R2
verified a 1,200-row export, cross-account denial, exactly 24-hour availability,
expired download denial and idle status, and removal of all synthetic accounts
and private files. The actual R2 lifecycle rule remains scoped to
\`profiles/exports/v1/\` with a 24-hour age limit. No production activation, real
purchases, permanent deletion or backup/processor reconciliation is implied.
