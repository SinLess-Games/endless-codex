# Infrastructure

Local Terraform credentials live in this directory's ignored, owner-only `.env`, separate from the root Vite `.env` and Worker `.dev.vars`. The tracked `.env.example` lists required names only. Use separate scoped Cloudflare API tokens, R2 S3-compatible state access keys and Grafana service account credentials for development and production. Do not copy runtime ingestion tokens into these fields.

From the repository root:

```sh
node scripts/infrastructure/terraform.mjs dev check
node scripts/infrastructure/terraform.mjs prod check
```

The check reports missing names without printing values. The Cloudflare roots now exist under `infrastructure/environments/dev` and `prod`. Each declares six existing resources with import blocks, destruction protection and an independent R2 backend. Terraform 1.16.4 and Cloudflare provider 5.29.0 are pinned; retain both provider lock files. Historical state-only imports are documented in the inventory runbook; no new imports are needed. Never put credential values in Terraform variables, backend configuration, plan arguments or state. Review plans securely, validate backend locking and backups, and follow ADR-025 before applying changes. CI must inject narrowly scoped credentials through its protected environment, not copy a developer's local file.

## Local validation and import gate

Validate without authenticating to or initializing remote state:

```sh
terraform fmt -check -recursive infrastructure/environments
terraform -chdir=infrastructure/environments/dev init -backend=false -input=false
terraform -chdir=infrastructure/environments/dev validate
terraform -chdir=infrastructure/environments/prod init -backend=false -input=false
terraform -chdir=infrastructure/environments/prod validate
```

The four roots now target `sinless-industries/endless-codex/terraform/{dev,prod}/{cloudflare,grafana}/terraform.tfstate`. The original dedicated state buckets remain managed and destruction-protected for recovery; never recreate or destroy them. The new location contains verified copies of the three adopted state files. Development Grafana is intentionally absent. Use only prefix-scoped temporary S3 credentials with a session token. Do not initialize, migrate or write state until cross-prefix denial, lock contention, backup recovery and state identity are verified, and old backend writers are disabled.

After verifying the missing backend credentials and all remote state gates in the [inventory runbook](../docs/operations/phase-4-resource-inventory.md), initialize each backend through the credential launcher, verify exactly six existing Cloudflare resources per environment in the copied state. Review a normal plan, resolving all unexpected differences. Do not reimport or apply resource changes as part of this backend cutover. The optional [Phase 4 expansion](phase4-expansion.md) now defines gated Cloudflare resources, Worker deployment handoff and independent Grafana roots. Keep every expansion toggle off for initial imports; review and approve new resources separately.
