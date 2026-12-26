# ADR-025: Isolated environments and automated release management

> **December 24 amendment:** Retire application monitoring, external telemetry and Grafana management. Preserve R2 state safety, deployment readiness probes, rollback verification, and business/security audit records. No live resources are deleted by the code retirement.

**Status:** Accepted direction, November 30, 2026; implementation and operational verification pending.

## Context

Phase 4 connects the backend and UI foundations to real services. The owner approved two environments, restricted hosted development, tag-triggered automated deployments, gradual production rollout, automatic application rollback, Terraform for Cloudflare and Grafana Cloud, R2 remote state, daily drift detection and Cloudflare-managed application secrets.

## Decision

- Development: local Wrangler plus hosted dev.endless-codex.com, protected by Cloudflare Access for authorized developers and testers; narrowly scoped service identities for automated checks. No public alternative Worker or preview URL bypass.
- Production: endless-codex.com. Separate Workers, D1, KV, queues, storage, rate-limit namespaces, credentials, flags and telemetry. Local development uses local or explicitly designated development resources, never production. No staging environment.
- GitHub Actions automates deployments exclusively from protected version tags: development prereleases (for example v0.2.0-dev.1), production stable tags (for example v0.2.0). Proposed tag syntax is subject to workflow validation. Verify tag provenance, pinned toolchain, tests, security, environment and release eligibility; production retains the previously agreed explicit approval gate. After approval, upload, rollout, checks, rollback and notifications run automatically. Ordinary branch pushes run checks, not deployments.
- Record previous deployable Worker version, tag, config revision and migration state. Development rolls out at 100%; proposed production steps are 10%, 25%, 50% and 100%, with version-attributed health, error, latency and asset checks. Gate each step; insufficient evidence blocks progression. Automatically roll back to the last compatible version on failed health gates and verify recovery; alert Discord on failure or failed recovery. Database recovery remains separately authorized. Require backward-compatible schema and binding changes, and compatible static assets across active versions.
- Terraform manages Cloudflare resources and supported Grafana Cloud dashboards, alerts and policies. Wrangler owns application version uploads and deployment traffic. Define ownership for Worker settings and bindings so neither tool overwrites the other.
- Bootstrap independent private R2 state buckets for each environment. Scope access, protect state and plan artifacts, back up state independently, validate restoration and pinned Terraform S3 lockfile behavior before enabling automation. Serialize changes per environment, including out-of-CI changes. Never publish state or rely on CI concurrency alone as a lock.
- Run daily Terraform drift detection for both providers and environments; send sanitized Discord alerts and require approval for remediation. No scheduled auto-apply. Explicitly approve production infrastructure applies.
- Cloudflare Worker Secrets or Secrets Store holds runtime secret values. Local ignored development secrets are permitted. CI needs separately scoped bootstrap authentication, preferably short-lived where supported. Do not put application secret values in Terraform resource state, tracked files, public variables, frontend assets or logs. Terraform state and plans must still be treated as sensitive.

### Phase 4.13 secrets and configuration management (approved November 30, 2026)

- Centralize application secret management using the previously approved Cloudflare-managed runtime secrets direction. Keep hosted development and production credentials separate; local ignored development configuration may contain only authorized development credentials. Separate application runtime, infrastructure bootstrap, CI and telemetry credential scopes. The exact choice of Worker Secrets versus Secrets Store per integration remains an implementation decision.
- Rotate long-lived secrets every 90 days or sooner where provider policy requires. Prefer short-lived, narrowly scoped credentials where supported; revoke or replace compromised credentials immediately rather than waiting for their rotation date. Automate rotation where provider APIs and safe rollout permit; track manual rotation obligations and alert on overdue credentials. Do not apply blanket rotation to encryption/signing keys without reviewing existing data, sessions and key-version compatibility.
- Maintain an inventory of credential names, owners, environments, scopes, expiry and rotation status without recording values in documentation, telemetry or deployment output. For planned rotations, validate replacement credentials and affected integrations, use overlap only where supported and safe, then revoke superseded credentials. Recovery and rollback must not reactivate revoked or compromised credentials.
- Validate environment-specific configuration before every deployment. Check required names, formats, target identity, dependency and feature-gate compatibility without printing values. Block release on invalid required configuration. Verify integration health after rotation and deployment. Never copy production credentials into development or expose secrets in VITE variables, client bundles, tracked files, Terraform state/plan values or logs.
- Preserve explicit production approval, protected CI environments, least privilege and audited secret administration. Resolve the existing AGENTS.md restriction on workflow credentials before implementing deployment bootstrap authentication; do not silently weaken housekeeping workflow permissions. See ADR-004 for access boundaries.

Provider-specific rotation capabilities, secret store selection, credential inventory, schedule automation, rollout compatibility and failure recovery tests remain implementation gates. No credentials have been read, created, rotated or revoked by this documentation decision; no live configuration or deployment is authorized.

### Phase 4.18 infrastructure budgets

Maintain owner-approved per-service budgets and visibility into development and production usage, with Grafana dashboards and Discord-only infrastructure spending alerts as specified in ADR-006. Do not automatically stop services or enforce discretionary hard monetary caps merely because a budget is exceeded; implement legally required caps where applicable after review. Provider quotas and existing application credit, abuse and security limits remain independent. Budget alerts do not authorize new charges, paid capacity, provisioning or automatic infrastructure remediation. Review actual plans, pricing, free allowances and billing attribution before approving resources or changing capacity. Budget values, billing periods, shared-cost allocation, data collection, staff responsibilities and operational response procedures remain implementation decisions.

### Phase 4.19 environment-specific release controls

Keep the authoritative Boolean registry and durable revision history isolated by environment, using each environment's own trusted D1 state. Environment-specific values are independent, not a cross-environment override layer. Never copy development flag state into production automatically or accept environment selection from untrusted clients. Default unreleased or missing flags to off; verify feature dependencies and actual readiness before enabling a flag. Use explicitly authorized, audited changes for emergency disable and rollback; retain an authorized recovery path if an administrative entry gate is off. Do not automatically re-enable a disabled flag during deployment or restore. Define propagation and recovery objectives, safe in-flight operation handling and production approval procedures before activation. No new binding, deployment or live flag mutation is authorized.

## Consequences and implementation prerequisites

The current Wrangler configuration has one deployment target. Introduce explicit environment selection and isolated bindings, verify resource identities and quota/cost, regenerate Worker types, and review origin/access boundaries including native clients. Import existing resources before managing them; do not recreate or destroy live data. Current AGENTS.md prohibits non-GitHub workflow credentials: revise that restriction explicitly for least-privilege deployment and infrastructure bootstrap credentials before implementing workflows, preserving the existing housekeeping restriction. Confirm GitHub plan, runner availability, protected tags and approval mechanism before relying on them.

Automated deployment is an accepted target, not authorization to deploy immediately. Validate rollback compatibility, traffic attribution, static asset version skew, R2 state locking, release health thresholds, Discord redaction and credential scopes. If rollback is not possible, halt and escalate; never restore a database automatically. No resource creation, DNS change, secret mutation or live deployment in this documentation milestone.

## References

- [Wrangler environments](https://developers.cloudflare.com/workers/wrangler/environments/)
- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Gradual deployments](https://developers.cloudflare.com/workers/versions-and-deployments/gradual-deployments/)
- [Rollbacks](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/)
- [Version skew and static assets](https://developers.cloudflare.com/workers/versions-and-deployments/version-skew/)
- [R2 remote backend](https://developers.cloudflare.com/terraform/advanced-topics/remote-backend/)
- [R2 limits](https://developers.cloudflare.com/r2/platform/limits/)
- [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)

## December 23 amendment: private-repository release authorization

The owner approved keeping the repository private and using an independently enforced
owner-signed production approval rather than purchasing a plan. GitHub-hosted runners
perform validation and build immutable artifacts, but must not possess production
deployment credentials or the owner signing key. The independent release controller
owns the trusted owner public key, credential store and durable replay/rollout ledger.
It verifies the exact repository, source commit, version tag, artifact SHA-256,
production environment, short approval expiry and one-time nonce. It independently
checks source ancestry, successful CI and artifact identity before accepting a claim.
A workflow-produced boolean, modified verification script or unsigned tag cannot grant
production access. A tag no longer constitutes an approval by itself; the controller
must retain an immutable accepted tag-to-commit mapping and reject replacement.

The controller performs deployment and rollback itself; it never hands raw production
credentials to a workflow. Preserve the existing health, schema, asset, rollback and
explicit approval gates. This supersedes native GitHub protection as the mandatory
production authorization mechanism only once the independently administered controller
is deployed, its trust root is enrolled by the owner, and its bypass/replay tests pass.
Until that point the existing protected-ref preflight remains fail-closed. Local tests
are not evidence of an independently enforced production gate. The owner must create
or enroll a distinct signing key and retain exclusive control of its private half.

## December 24 amendment: central R2 state

The owner directed Terraform state to the existing private `sinless-industries` R2 bucket under the `endless-codex/terraform/` prefix. Separate `dev/` and `prod/` prefixes and provider-specific keys preserve logical isolation. This supersedes the dedicated backend buckets in the original decision, not the requirement for isolated credentials. Use R2 temporary S3 credentials scoped to the exact environment prefix, including a session token; never give the Terraform launcher the parent bucket credential. Verify cross-prefix denial, lock contention, and state recovery before activating the new backend. Preserve the original state objects and buckets as recovery copies; do not operate both backends or remove the old managed bucket resources. No infrastructure apply is authorized by this decision.
