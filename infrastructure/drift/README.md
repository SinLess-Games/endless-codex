# Daily infrastructure drift

The monitor is intentionally not a GitHub Actions workflow: repository policy prohibits external credentials in those workflows. A dedicated homelab CronJob (not a CI runner) can perform the scheduled checks independently of the desktop. The manifest is a **suspended, non-deployable template** until the image, storage and credentials are approved and verified.

Each run must use pinned Node 22 and Terraform 1.16.4 with the checked-in provider lock files, checkout of an owner-approved revision, and freshly initialized state backends. Do not copy local state or Terraform caches with credentials into the image. Do not initialize or write an empty remote state; verify existing state identity and use backend locking. A deployment image must have writable memory-backed work directories for Terraform initialization and copy projected credentials to private 0600 files owned by the nonroot runner. The init container copies an immutable image's reviewed configuration into a private memory-backed work volume, installs credentials with owner-only permissions, and initializes only the previously adopted roots. It leaves missing development Grafana state uninitialized. The image must place scripts and infrastructure under /app and include the reviewed tools; no credential files may be present in its layers. Never relax the launcher's 0600 credential checks or attach cluster API permissions.

Provision distinct credentials for development and production: Cloudflare read-only API access restricted to the relevant managed services; R2 temporary Object Read & Write credentials scoped to `endless-codex/terraform/dev/` or `endless-codex/terraform/prod/` within `sinless-industries` (lockfile operations require writes); Grafana service account with read access to the relevant dashboards/alert groups. Populate the ignored infrastructure/.env format including the matching AWS_SESSION_TOKEN. R2 temporary credentials expire. The suspended template mints one-hour sessions in its init container using the owner-only `r2-parent.json` mounted from the operations secret. It removes the temporary parent copy and uses a separate memory-backed `/tmp` which is not mounted into the checker. Verify live renewal and scope before enabling the CronJob. Never mount the bucket-wide parent token into the Terraform checker. Development Grafana is unverified because the state was never initialized; do not create a state or apply resources just to obtain a successful status.

The optional `--metrics` argument publishes four status points only (environment, provider and 0 clean / 1 drift / 2 unverified). It never exports Terraform diagnostics, state, secrets or plan output. Store the metrics-only credential in the ignored owner-only `infrastructure/.drift-metrics.json`:

```json
{
  "endpoint": "https://otlp-gateway-REGION.grafana.net/otlp/v1/metrics",
  "instanceId": "12345",
  "token": "REPLACE_WITH_STACK_SCOPED_METRICS_WRITE_ONLY_TOKEN"
}
```

Use a new Grafana Cloud access policy with metrics:write only for the intended stack. Separate it from the Terraform Grafana service-account token. The monitor refuses URL redirects, refuses arbitrary endpoints and treats partial ingestion as failure.

Configure a dedicated Grafana alert to the existing Discord-EndlessCodex-Prod contact point without rewriting the shared notification policy. Evaluate the most recent points from the last 30 hours and flag drift (1), unverified (2) or missing daily samples. Test the alert and verify receipt in the intended Discord channel before marking monitoring active. A clean result is not evidence that the production deploy controller is healthy. No scheduled remediation or infrastructure apply is permitted.

Local check (no metric publication): `node scripts/infrastructure/drift.mjs`. A missing or empty managed state or provider failure returns unverified. Exit 0 = all clean, 2 = drift, 1 = unverified or publication failure.
