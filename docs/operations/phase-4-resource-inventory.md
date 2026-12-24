# Phase 4.2 Cloudflare resource inventory

Read-only review: December 1, 2026. Scope: the Cloudflare account containing the Endless Codex zone and the D1/KV IDs declared in the current Wrangler configuration. No resources were created, changed, imported or deployed.

## Verified resources

| Resource               | Development                | Production candidate           | Observed status                                                  |
| ---------------------- | -------------------------- | ------------------------------ | ---------------------------------------------------------------- |
| D1                     | endless-codex-dev          | endless-codex                  | Both exist; production candidate ID matches Wrangler             |
| KV                     | endless-codex-kv-dev       | endless-codex-kv               | Both exist; production candidate ID matches Wrangler             |
| OTLP queue             | endless-codex-otlp-dev     | endless-codex-otlp             | Both exist; zero registered producers and consumers              |
| OTLP dead-letter queue | endless-codex-otlp-dev-dlq | endless-codex-otlp-dlq         | Both exist; zero registered producers and consumers              |
| Media R2               | endless-codex-assets-dev   | endless-codex-assets-prod      | Both exist; managed public endpoints disabled; no custom domains |
| Terraform state R2     | endless-codex-tfstate-dev  | endless-codex-tfstate-prod     | Both exist; managed public endpoints disabled; no custom domains |
| Worker                 | Not found                  | Not found                      | No Endless Codex script returned by account list                 |
| Worker custom domain   | Not found                  | Not found                      | No Worker domain returned for the project zone                   |
| Cloudflare Access      | Not found                  | Not required by current design | No matching Endless Codex application identified                 |

The development/production assignments are inferred from resource names and existing ADRs, not proof of isolation or actual usage. The Wrangler configuration still declares one deployment target, with no explicit development environment or R2 bindings. Rate-limit namespace IDs 1001 and 1002 are declared; account-wide uniqueness and deployed enforcement are not verified. The credential loader exists, but Terraform environment roots, imports, state lock and restoration tests are not established.

## Domain blocker

Cloudflare reports endless-codex.com as moved, on a Free Website zone. Assigned nameservers are lola.ns.cloudflare.com and yevgen.ns.cloudflare.com; a public DNS lookup from the authorized development PC returned ns21.domaincontrol.com and ns22.domaincontrol.com instead. The Cloudflare zone contains nine DNS records, including mail-related records; these are not proof of current authoritative DNS. No development hostname was identified in the zone records. Review authoritative DNS and current hosting intent with the owner before any nameserver, DNS, routing or Access changes. Cloudflare documents automatic removal of Free zones remaining moved for seven days; time of transition was not verified.

## Remaining gates

- Confirm authoritative DNS, hosting target and preservation of existing website and mail records.
- Confirm account-level Workers plan, actual usage and budget; the zone plan does not establish the Workers plan.
- Confirm environment assignments, credential scopes, queue delivery, database migration state and rate-limit namespace uniqueness without accessing player data.
- Verify R2 IAM, state bucket contents only as separately authorized, backend locking, backups and recovery; disabled public endpoints do not establish all access controls.
- Write Terraform roots and a reviewed import plan for existing resources. Never recreate existing data-bearing resources. Separate ownership of Terraform configuration and Wrangler deployment.
- Plan the missing Worker deployment and protected development Access configuration; obtain explicit approval before any live changes. Review future job queues, backup storage and optional integrations separately.

Official references reviewed December 1, 2026: [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [KV limits](https://developers.cloudflare.com/kv/platform/limits/), [R2 limits](https://developers.cloudflare.com/r2/platform/limits/), [Queues limits](https://developers.cloudflare.com/queues/platform/limits/), [DNS zone status](https://developers.cloudflare.com/dns/zone-setups/reference/domain-status/). No account-specific capacity or cost approval is implied.

## December 1 follow-up: DNS and Terraform state authentication

- The .com registry delegation was verified as `lola.ns.cloudflare.com` and `yevgen.ns.cloudflare.com`. Google Public DNS returned the new delegation while Cloudflare's recursive resolver still returned the previous GoDaddy nameservers. The Cloudflare zone API still reported moved at the time of the check. Recheck zone activation, authoritative DNS, web and email records before configuring custom domains.
- A fresh read-only Cloudflare inventory confirmed the same twelve resources listed above. No duplicates should be created. Both Terraform state buckets exist in the default jurisdiction.
- Terraform v1.16.4 is installed on the authorized development PC. The infrastructure credential loader reports that Cloudflare API token and Grafana credential fields are populated for both environments. Both saved Cloudflare API tokens returned active from the user-token verification endpoint; this does not establish every service permission or Grafana connectivity. The existing tokens could not list token permissions or inspect token policies (HTTP 403).
- The connected Cloudflare account could read account token permission groups and list existing account tokens; no matching state token names were returned in that check. A subsequent credential-creation attempt was blocked before confirmed execution. No newly created credentials or environment-file updates were confirmed. Do not retry via an alternate mechanism to bypass that restriction.
- The four R2 S3 credential fields remain unconfirmed/missing. Terraform imports have not started; no remote state initialization, state writes, resource changes, applies, or deployments were confirmed.

### Required state credentials

Use distinct account-owned R2 credentials with Object Read & Write access restricted to the corresponding state bucket only. Use the approved 90-day rotation policy. No broader bucket administration or application/media storage access is required for backend state. Preserve the existing Cloudflare management API and Grafana credentials separately.

| Environment | State bucket               | Local credential fields                            |
| ----------- | -------------------------- | -------------------------------------------------- |
| Development | endless-codex-tfstate-dev  | DEV_AWS_ACCESS_KEY_ID, DEV_AWS_SECRET_ACCESS_KEY   |
| Production  | endless-codex-tfstate-prod | PROD_AWS_ACCESS_KEY_ID, PROD_AWS_SECRET_ACCESS_KEY |

Cloudflare dashboard: Storage & databases > R2 > Overview > Manage API Tokens > Create Account API token. Select Object Read & Write and restrict it to exactly one state bucket. Repeat for the other environment. Store the returned S3 Access Key ID and Secret Access Key in the matching fields of the owner-only, Git-ignored `infrastructure/.env` on the authorized PC. The secret is shown once; never paste it into chat, commit it, include it in backend HCL or plan arguments, or print it in terminal output. Do not use an arbitrary management bearer token as an S3 credential.

Run the existing loader's `dev check` and `prod check` commands from the repository root. These check presence, not authentication. Next verify each backend can read/write and lock its own state without accessing the other environment; use a dedicated disposable test key, not an existing state object. Confirm no pre-existing state ownership conflict before import. Configure separate S3-compatible R2 backends, explicit state keys, credentials supplied through the environment, and test Terraform's S3 lockfile semantics on R2 with the pinned version before importing. HashiCorp does not guarantee compatibility with alternative S3 providers. Never bypass a lock or overwrite existing state. Confirm private access and independent backup/restore before enabling CI.

### Import sequence (pending)

1. Create separate Terraform roots and pin the reviewed provider and Terraform versions; reconcile with the current toolchain and ADR-025. Establish Terraform versus Wrangler ownership.
2. Verify the twelve existing resource identities and provider-specific import formats. Review current product limits and account quotas before any proposed additions.
3. Initialize each verified R2 backend, then import only existing resources into its corresponding environment state. Avoid duplicate ownership, including state buckets; protect data-bearing resources from destruction.
4. Review a normal Terraform plan for each environment. Investigate all drift and any create, replacement, update or destroy proposals. No infrastructure apply is authorized by the import alone.
5. Record import counts and sanitized plan summaries, validate state locking and recovery, and request separate approval for missing resources.

References reviewed December 1, 2026: [R2 authentication](https://developers.cloudflare.com/r2/api/tokens/), [R2 S3 setup](https://developers.cloudflare.com/r2/get-started/s3/), [Cloudflare remote R2 backend](https://developers.cloudflare.com/terraform/advanced-topics/remote-backend/), [Terraform S3 backend](https://developer.hashicorp.com/terraform/language/backend/s3), and [Terraform state locking](https://developer.hashicorp.com/terraform/language/state/backends).

### Terraform roots prepared

Both environment roots now exist under `infrastructure/environments/`, with six resource declarations and six import blocks each, based on the verified account inventory. Terraform 1.16.4 and Cloudflare provider 5.29.0 are pinned. All resources have `prevent_destroy`; both R2 backends specify S3 lockfiles and distinct buckets. Resource import ID formats were checked against the provider's version-specific documentation. Local provider initialization with `-backend=false`, formatting and validation passed for both roots. This is configuration validation only, not evidence of remote authentication, import success or a no-change plan. Backend credentials, isolation, locking, existing state checks and recovery remain gates. No remote state writes or infrastructure applies were performed.

## December 3 verification: active zone and scratch imports

- Cloudflare reports the zone active. Google and Cloudflare public DNS both return the assigned nameservers. The zone lists five CNAME, one MX and three TXT records. Website origin and mail delivery were not tested; no DNS changes were made.
- A fresh account inventory confirmed the twelve existing D1, KV, queue and R2 resources. No matching Worker script or Access application was listed. Both Terraform roots passed formatting and validation, and both credential-loader tests passed.
- Signed R2 HEAD requests returned 200 for each credential's own state bucket and 403 for the other bucket. The configured state object and lockfile each returned 404 in both environments. This verifies the tested read paths and cross-bucket denial, not write scope, conditional locking, backup or recovery.
- Read-only plans in isolated scratch workspaces identified all six imports per environment. A second rehearsal imported all twelve resources into disposable local state only. No remote state or resource was written. After the rehearsal, plans proposed no creation, replacement or deletion, but did propose one D1 update in each environment solely for computed fields becoming unknown: `file_size`, `num_tables` and `version`.
- Do not apply either plan. The pinned provider's [D1 update implementation](https://github.com/cloudflare/terraform-provider-cloudflare/blob/v5.29.0/internal/services/d1_database/resource.go) sends an update request even though the observed differences are computed fields. Next, separately approve and test R2 locking and recovery on disposable keys, then review a state-only adoption procedure. Keep resource applies, Worker deployment, Access and DNS changes out of that procedure.

## December 3 follow-up: R2 locking and remote state adoption

- Both buckets passed Terraform lock contention and release tests on separate disposable keys. A competing Terraform operation was rejected while the lock was held. A disposable backup restored the expected resource identity and output to a new key with its own lineage. All probe state and lock objects were removed and verified absent.
- After confirming both intended state paths were empty, six existing resources per environment were adopted with state-only Terraform imports, development first. Both `cloudflare/terraform.tfstate` objects were read back and verified to hold exactly six managed instances with serial 6. Both locks cleared. No Cloudflare resource update, create, delete, Worker deployment or DNS change was applied.
- Post-import plans show no pending imports. Each still proposes the same computed-field D1 update, so do not apply those plans. Resolve or document that provider behavior and establish independent ongoing backup and recovery before enabling applies in CI.

## December 3 follow-up: clean plans and state-output apply

- The Terraform configuration now records D1 read replication as disabled in development and automatic in production, matching the live settings. The same pinned provider produced plans with no resource changes in either environment.
- The reviewed plans were applied in development and then production. Each reported zero resources added, changed or destroyed; only the Worker deployment contract output was recorded in state. Both R2 state files retained six managed resources, and subsequent plans returned no changes.
- The apply did not deploy a Worker, change DNS, or enable optional Terraform resources. Independent ongoing state backup and recovery, quotas and costs for new provisioning, and review of future changes remain separate gates.

## December 3 cost and quota review

The latest available Cloudflare R2 invoice, dated November 26, was USD 0.00. It does not establish the current account-level Workers subscription. The Cloudflare zone is Free Website; the account subscription and spend-policy endpoints returned HTTP 403. Treat the amounts below as published pricing and a point-in-time inventory, not an account-wide bill or cap. No upgrade, new resource or paid feature was enabled.

| Product                 | Account inventory or allowance                                                                                                                                  | Cost or activation gate                                                                                                                                                                                                                  |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workers                 | Four account scripts; no Endless Codex Worker. Free: 100,000 requests per day and 10 ms CPU per invocation.                                                     | Paid starts at USD 5/month account-wide, not per environment. Its base includes 10 million requests and 30 million CPU-ms per month. Confirm the subscription and benchmark actual CPU before choosing a plan.                           |
| D1                      | Two databases, both Endless Codex, with 12 KiB each. Free limit: 10 databases, 5 GB total, 5 million rows read and 100,000 rows written per day.                | Paid includes 5 GB, 25 billion rows read and 50 million rows written monthly. Measure rows, not just requests; reassess before production data or migrations.                                                                            |
| KV                      | Four account namespaces; two belong to Endless Codex. Free includes 1 GB, 100,000 reads and 1,000 writes per day.                                               | Measure write frequency and account-wide storage before enabling write-heavy features.                                                                                                                                                   |
| Queues                  | Six account queues, including four Endless Codex queues with no registered producers or consumers. Free: 10,000 operations per day and fixed 24-hour retention. | Paid: 1 million operations per month, then USD 0.40/million. A typical small message costs three operations before retries; confirm job volume and retention before adding queues.                                                       |
| R2 Standard             | Six account buckets, four for Endless Codex. Account snapshot: about 121 MB across 13 published Standard objects. Not a monthly operations total.               | Monthly allowance: 10 GB-month, 1 million Class A and 10 million Class B operations. Above that: USD 0.015/GB-month, USD 4.50/million Class A and USD 0.36/million Class B. Use Standard for state; size independent backups separately. |
| Access, WAF, AI Gateway | No active project Access app found. The Free zone custom WAF and rate-limiting entrypoints returned 404. Free WAF publishes five custom-rule slots.             | Verify Access seat and identity-provider eligibility, current ruleset quotas, and isolation before provisioning. AI Gateway core features are free; upstream inference and excess log usage are separate.                                |

Plan on USD 0 in additional fees for this state-only change, not a guaranteed monthly bill. A later Workers Paid launch starts at USD 5/month before metered overages. For illustration, 5 million requests at 5 CPU-ms each and 500,000 small, normally delivered queue messages would be about USD 5.20/month if no other account usage consumed the included amounts and other products stayed within their allowances. This excludes Grafana, domains, AI inference and tax. Keep optional queues, backups, Access, DNS, WAF and AI Gateway disabled until separately reviewed.

### Remaining closeout

- Foundation checks, self-hosted runner readiness, security scan and linked-issue check passed on PR #30 at commit `afa1b02`. The Housekeeping path-label job was still queued at the time of review. PR review and Phase 4 acceptance are still open.
- Confirm the account-level Workers subscription and spending controls with a billing-authorized view. Review budget and usage per optional feature before any activation. A notification threshold is not a universal hard cap.
- Select an independent, private backup location; document rotation and restore testing for real state before enabling routine CI apply. Disposable lock and restore tests already passed.
- Production Grafana ownership was adopted separately: the existing dashboard and alert group are in production R2 state. Alert rules remain paused until telemetry and the dedicated Discord route are verified. No Grafana development state was initialized.

Sources: [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [KV pricing](https://developers.cloudflare.com/kv/platform/pricing/), [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/), [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [WAF custom rules](https://developers.cloudflare.com/waf/custom-rules/), [AI Gateway pricing](https://developers.cloudflare.com/ai-gateway/reference/pricing/) and [PR #30](https://github.com/SinLess-Games/endless-codex/pull/30).

## December 24 live reconciliation

The Cloudflare zone is active on the Free Website plan with the assigned Cloudflare nameservers. The production custom domain is enabled and returned HTTPS 200. The existing six declared resources per environment match the live inventory: two distinct D1 databases, two KV namespaces, four queues, four R2 buckets. All four project R2 buckets have disabled managed public endpoints and no custom domains. No duplicate resources are needed.

Both Cloudflare remote state objects and the production Grafana state object exist; no lock object was present at the check. Development Grafana state remains absent. This verifies object presence, not the current Terraform plan or ongoing backup recovery. Re-establish scoped credentials and run locked read-only plans before concluding there is no drift.

Production Worker `endless-codex` is live with its D1, KV, OTLP queue and rate-limit bindings. Production OTLP has one registered producer and consumer. The development Worker settings endpoint returned 404, its custom domain was absent, and the development hostname did not resolve from the authorized workstation. Existing Access policies include restricted main development access and four narrowly scoped native-path bypasses; verify application-level authorization on those paths before restoring any development Worker. No route, DNS or access policy changes were made. Development telemetry has no registered producer or consumer. The separate private release controller is provisioned, but no automatic application deployment is enabled.

The subscription endpoint still returns HTTP 403: the zone's Free Website plan is not proof of the account-level Workers plan or a spending cap. No resources were created or modified during reconciliation. Review the account plan and resource quotas, restore secure Terraform credentials, and agree which reviewed development build should be deployed before enabling any missing service.

### December 24 restoration preflight

- Local full ESLint passed after correcting the controller test globals and unused import (`f131561`); all 40 infrastructure regression tests passed. The hosted rerun is pending.
- All six hosted Android Access fixture tests passed, including rejection of wrong audience, issuer, expiry and tampered signature. The development Vite build, generated-config isolation guard and Wrangler dry run passed with telemetry browser injection disabled. These do not verify the deployed Access policies or live runtime bindings.
- Both credential presence checks fail because the owner-only `infrastructure/.env` is absent. The desktop Terraform version (1.14.0) differs from the pinned 1.16.4; restore the pinned toolchain before remote initialization. No state or resource changes were attempted.

Before restoring the development Worker, obtain current owner-approved scoped credentials and confirm that the account plan and expected resource use are acceptable. Verify the existing dev state (do not import again), D1 migration history and isolated locked plan. Verify restricted Access and each native bypass path, select an exact green development artifact, then review the development-only deployment and rollback scope. Never enable production feature flags or copy production data, credentials, or bindings into development. After restoration, verify unauthenticated route restrictions, authorized development access, native authorization, D1/KV/queue bindings and telemetry. Keep the milestone open until those live checks and independent state backup/recovery pass.

### December 24 central state migration staging

Owner requested central storage in the existing `sinless-industries` bucket. Confirmed the destination prefix was empty, private (managed public endpoint disabled, no custom domains), and had no conflicting lifecycle expiration or object locks. The three source state objects and no active lockfiles were observed. Copied them to `endless-codex/terraform/dev/cloudflare/terraform.tfstate` (serial 7, six resources), `endless-codex/terraform/prod/cloudflare/terraform.tfstate` (serial 7, six resources), and `endless-codex/terraform/prod/grafana/terraform.tfstate` (serial 1, two resources). Parsed destination state matched source, including resource data, lineage and serial; no state content was emitted. Source ETags remained unchanged during copying and original objects were retained. Development Grafana remains absent.

Backend definitions now target the new paths. The launcher requires temporary R2 session credentials for the selected environment. Cloudflare's temporary access credential API supports prefix scope; issue short-lived credentials for each exact environment prefix and keep the parent key in a separate trusted broker. An ordinary bucket-scoped key is not acceptable for the shared bucket. Verify access to the intended prefix and denial to the other prefix and unrelated keys, then test pinned Terraform lock contention and backup/restore with disposable keys in each prefix. Disable old backend writers before initializing the new backend; verify copied source lineage, serial and resource counts again immediately before cutover. Reconcile any changed source state rather than overwriting either copy. Retain old buckets and their managed resource definitions for recovery. Do not reimport or apply any infrastructure changes. The staging copies are verified; live backend cutover, credential refresh and read-only plans remain pending.
