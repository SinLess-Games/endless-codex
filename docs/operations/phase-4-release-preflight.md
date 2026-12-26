# Phase 4.1 Worker release preflight

Status: release selector and rollout policy implemented; self-hosted foundation CI passed December 2, 2026. Deployment and protection gates remain open. No release or deployment performed.

The tag-only workflow `.github/workflows/worker-release-preflight.yml` checks the GitHub protected-ref signal, requires the tagged commit to be reachable from `origin/master`, and runs the release selector and its tests. The existing PR workflow also tests the selector. The workflow uses only read-only repository permissions and no Cloudflare or Grafana credentials.

| Accepted tag | Environment | Worker            | Hostname              |
| ------------ | ----------- | ----------------- | --------------------- |
| v0.2.0-dev.1 | development | endless-codex-dev | dev.endless-codex.com |
| v0.2.0       | production  | endless-codex     | endless-codex.com     |

The syntax requires a positive development sequence and disallows leading-zero version components, other prerelease labels and build metadata. The package version must match the tag's base version (development may also match the exact prerelease). The selector flags production as requiring approval; it does not grant approval. This workflow is intentionally not a deployment mechanism.

## Self-hosted CI verification (December 2, 2026)

All four repository-scoped runners are online: general CI, Linux x64, Android ARM64 packaging and Windows x64. Docker starts at system startup and containers use persistent state with restart unless stopped; Windows uses an automatically starting guest service. The full foundation workflow [run 46988081837](https://github.com/SinLess-Games/endless-codex/actions/runs/46988081837) succeeded, including native Rust, Worker and browser checks. The housekeeping run failed on single-file cone-mode checkout and missing objects in a reused partial checkout. The correction uses isolated sparse config and full-history security checkout paths, non-cone sparse mode, explicit YAML-parser availability, and a fail-closed completeness check before TruffleHog. Regression fixtures passed for single-file checkout and complete/shallow history detection. The corrected security-scan job passed; the remaining housekeeping jobs are pending on the latest run.

The Windows guest installers for Git, Rust 1.90, MSVC Build Tools and WebView2 returned success, and the runner service restarted successfully with the tools configured. All three platform prerequisite jobs passed in [runner-readiness run 46993540621](https://github.com/SinLess-Games/endless-codex/actions/runs/46993540621). This includes a Windows MSVC-linked Rust executable, Linux native Rust compilation/execution and Android ARM64 C/Rust compilation. Actual Tauri package builds and installation are still unverified on the new runners. Release-only package workflows remain unchanged. The Phase 3 squash merge introduced a packaging runbook conflict; it was resolved by retaining the historical runbook and adding the current self-hosted packaging runbook without rewriting branch history.

## Isolated Worker build verification (December 2, 2026)

The production base configuration and explicit `dev` Wrangler environment use the inventoried separate D1, KV and telemetry queues/DLQs, distinct rate-limit namespace IDs, explicit custom domains and disabled workers.dev/preview URLs. Local Vite development selects dev and forces local resource simulation. No new runtime bindings for future features are enabled. An independent generated-config guard checks the Worker name, selected environment, routes, bindings, rate-limit namespaces, expected public variables and asset routing. It rejects known cross-environment and unexpected binding changes without logging configuration values. The PR workflow validates the production build and explicitly builds and dry-runs development, restoring the production build afterwards.

A scratch checkout without repository credential files passed binding type regeneration, TypeScript build-mode checks, 32 targeted CORS/CSRF tests, both Vite builds, both Wrangler dry runs and the generated-config checks. Sixteen pure infrastructure regression tests passed, including negative configuration fixtures. Cloudflare account-wide namespace uniqueness, live resource permissions and hosted development Access remain unverified. No remote Worker or database mutation was performed.

## Outstanding gates

- Establish and verify restrictive tag creation/update/deletion rulesets and production GitHub Environment required-reviewer settings. A protected-ref signal alone does not prove the required policy is correctly configured. On December 2, the repository rulesets API returned HTTP 403 due to private-repository plan eligibility; no protected production environment was identified. GitHub documents that required reviewers for private repositories are not available on Free, Pro or Team plans. Do not weaken release gates or change repository visibility; owner review of plan eligibility or a separately approved equivalent release-approval design is necessary. No remote GitHub settings were changed.
- Reconcile dev and prod Wrangler bindings with the Terraform outputs and verified account inventory. Keep local development isolated from production, explicitly select each environment, verify unique rate-limit namespace IDs, regenerate Worker binding types, and address hosted dev origin/Access behavior. Local environment-specific Wrangler changes passed offline checks; verify live resource identities and Access before activation. Do not deploy the base configuration to development.
- Generated production/development configurations and dry runs passed. Before enabling deployment, preserve immutable separate artifacts per environment and verify migration compatibility, version-attributed runtime behavior and provenance.
- Resolve AGENTS.md's workflow-credential restriction before adding scoped CI deployment and infrastructure credentials; preserve housekeeping restrictions. Confirm actual account plans and cost limits.
- Complete Phase 4.2 R2 authentication, lock/recovery tests, imports, zone activation and restricted dev Access before deploying.
- The pure rollout policy and 16 release/rollout/credential-isolation and build-target regression tests are implemented and passing. Add gated release jobs, immutable build provenance, approved thresholds, version-attributed evidence collection and rollback execution, Discord notifications and daily read-only drift checks. For a first deployment there is no prior version to roll back to; require a separate bootstrap plan. Rollback must not automatically restore databases.
- Production rollout remains explicitly approved, with planned 10%, 25%, 50%, and 100% stages. Do not enable these until minimum evidence, error and latency thresholds, asset version compatibility, and rollback behavior are validated.

References: [Wrangler environments](https://developers.cloudflare.com/workers/wrangler/environments/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/), [rate-limit bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/), [gradual deployments](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/), [rollback](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/), and [GitHub environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).

## December 22 follow-up

The owner directed all CI to GitHub-hosted runners. All eight workflows now use standard Ubuntu 24.04 or Windows 2022 runners; the initial Linux and Windows prerequisites passed. Android's initial run failed because `sdkmanager` was not on PATH; both Android workflows now invoke its absolute SDK path. The new CI run is pending. Fifteen release selection, rollout policy and build guard tests passed locally.

A read-only GitHub preflight still returned HTTP 403 for repository rulesets, and only the unprotected `copilot` environment exists. Keep the protected-tag fail-closed gate and explicit production approval; do not publish the repository or upgrade its plan without owner approval. No production tags or environments were created.

A disposable, unbound Cloudflare Worker exercised real version deployment: stable version at 100%, new candidate at 10%, then stable at 100% again. Each traffic allocation was read back from the provider. The temporary Worker was deleted. This verifies deployment API and traffic rollback mechanics, not application-specific health checks, asset compatibility or data migration safety. No development or production Worker, DNS, database or credentials changed.

## December 23 implementation closeout progress

- GitHub-hosted Linux, Windows and Android readiness, housekeeping and commit checks passed.
  The tRPC browser check and all three authentication integration scripts passed on GitHub.
  Corrected stale player MFA and admin-preview expectations and a platform-dependent native
  select interaction. Full hosted foundation CI is rerunning; do not infer success from local passes.
- Added `node scripts/infrastructure/drift.mjs` to run locked refresh-only plans for dev/prod
  Cloudflare and Grafana roots. It emits only timestamp, environment, provider and status.
  Regression tests verify clean, drift and unverified outcomes without exporting plan data.
  A run on the newly cloned desktop reported all four unverified because the ignored
  infrastructure credential file is absent. This is not an active daily Discord monitor.
- Draft release-tag ruleset is in `.github/rulesets/release-tags.json`. GitHub still returns
  HTTP 403 despite the connected user having repository admin permission. Production
  approval and credentials remain disabled. GitHub-hosted CI alone cannot enforce owner
  approval on this private repository's current plan. Obtain owner approval for a
  supported GitHub plan or a separately enforced signed-release architecture before
  enabling production deployment. No visibility change or plan purchase was made.
- The earlier state lock and restore rehearsal and both Cloudflare state-only imports are
  recorded in the [resource inventory](phase-4-resource-inventory.md). The disposable Worker
  rehearsal proves traffic rollback mechanics, not a real application release.

## Production baseline and application rollback rehearsal

The owner approved the initial production baseline from master at `2a13b9d`
(version 0.1.0), not the unmerged Phase 4 branch. A separate clean source archive
passed typecheck, 368 tests, the coverage gate, bundled Worker tests, and Wrangler
dry-run. The empty production D1 database received only the two master migrations.
The Worker was deployed with its static assets and custom domain on December 23.
Public HTTPS homepage, JavaScript, liveness and version returned HTTP 200; detailed
health confirmed runtime, D1 and KV. Queue producer and consumer registration were
verified; queue delivery remains unknown by public health design.

An identical master artifact was uploaded as candidate
`3a64d42d-f525-4274-818d-c99a804bf86a`. Cloudflare accepted a 90/10 split, all
four public probes returned HTTP 200, and the original
`63cfac5d-3d06-4e78-b88e-6757bc5fa4ba` returned to 100% traffic.
Provider deployment readback and post-rollback liveness passed. This validates an
application-level rollback rehearsal with identical code, not version-attributed
health and latency gates for a changed artifact. No Phase 4 migrations were applied.

The private release controller and its SQLite Durable Object are provisioned.
The owner public key and the GitHub read-only PAT are enrolled; an account-owned
Individual Workers Editor token scoped only to the production Worker was stored
directly in Secrets Store and bound to the controller. No deployment credentials
are in GitHub Actions. Automated use of those credentials remains disabled pending
independent source/artifact verification, durable rollout lifecycle and signed
request admission tests. Daily live Terraform drift monitoring is still pending.
