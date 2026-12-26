# Production observability preparation

> **Retired:** The owner removed application observability and monitoring from the project on December 24, 2026. This file is historical only. Do not enable its integrations or restore old resources. Deployment readiness checks and security/business audit records remain.

Status: prepared locally, not deployed. Development Queue-to-Grafana delivery for all three signals verified November 28, 2026; production preflight still blocks on the separate production Grafana token. Target: the top-level `endless-codex` Worker in the account hosting `endless-codex.com`, with the custom domain from `wrangler.json`. Do not use a named Wrangler environment: that would target a different Worker. November 28, 2026 inventory verified no existing Worker with this name or domain attachment, and both provisioned OTLP queues have no producers or consumers. Other four account Workers' visible rate-limit bindings did not use namespace IDs 1001 or 1002.

## Configuration and gates

- Development and production use the same Grafana stack but different access tokens and machine bearer tokens. Environment labels are checked against the receiving Worker's APP_ENV at admission and consumption; this prevents mislabeled traffic, not a hard tenant security boundary.
- The ignored `.env.production.secrets` file is a local staging file with restricted permissions. It contains the verified stack endpoint/instance, a newly generated production collector token and a field for a separate production Cloud Access Policy token. Never load it with Vite or use it for local development. Do not reuse the development Grafana token. Use required write scopes only (metrics:write, logs:write, traces:write). Enter the token locally, never in chat.
- The production Faro app (6654) exists with the production environment label and only the HTTPS production origin. Its public collector is configured in ignored `.env.production.local`; feature availability remains false. Do not turn on session tracking or tracing. Production builds must use the production public URL, not the development URL.
- Cloudflare-native logs remain enabled, invocation logs and native traces disabled, no native external destinations configured. The queued receiver is a restricted collector ingress, not an automatic exporter of all application logs or traces. Do not enable parallel exports that duplicate the same data. Review raw platform metadata, Grafana-side processing and the eventual trusted producer contract before activation.

Run locally:

```sh
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:coverage
pnpm build
pnpm exec wrangler deploy --dry-run
node scripts/observability/preflight-production.mjs
```

The final check is read-only and intentionally exits nonzero if credentials are missing or development/production secrets are reused. It does not establish validity/scopes of the production token. Do not enable public telemetry merely because the check passes.

## Activation sequence (requires explicit owner approval)

1. Confirm account, billing plan, retention and expected volume. Review the first-deployment impact on the domain and the application release readiness; no existing deployed version is available for rollback. Confirm zone/DNS records and permissions without replacing existing services. Keep both OTLP and Faro disabled in the first deployment. Use a non-public isolated Worker first if separately authorized; it needs separate credentials and must not point at production D1. ADR-016 currently allows local and production D1 only; any staging D1 requires a separate decision.
2. After separate deployment authorization and review of the exact built artifact, use Wrangler's supported `--secrets-file .env.production.secrets` flag on deployment to upload the four production settings as encrypted secret bindings. Do not execute the deployment command during preflight. Do not use `secret put` or `secret bulk` to stage secrets on a live Worker without approval: those commands can immediately deploy a new version. Confirm the deployed secret names without reading their values.
3. Verify hosted readiness, legacy/API behavior, rate-limit enforcement, disabled OTLP response (503), Cloudflare log privacy and queue configuration. Record the deployed version as rollback baseline.
4. After explicit activation approval, merge only the reviewed vars from [production-vars.example.json](../../config/observability/production-vars.example.json) into authoritative Wrangler configuration and regenerate Worker types. Keep secrets separate. Rebuild, rerun checks, deploy the reviewed configuration. Start with synthetic producer data and verify production environment labels in Mimir, Loki and Tempo. Check queue backlog, retry/DLQ counts, duplicate risk and CPU. Do not expose the machine bearer token to clients.
5. Enable the production Faro public build flag only after review of hosted CORS/CSP, approved privacy disclosure, retention and cost. Rebuild and deploy after approval. Test no sends before opt-in, exact approved fields, per-page temporary identifier, withdrawal and independently query the production Faro app. Verify the actual hosted origin; a local test cannot prove production CORS behavior.
6. Rollback: disable queue admission flags in authoritative config and redeploy the approved baseline; evaluate queued data before any retry/replay, do not purge or replay without authorization. A disabled consumer retries existing valid messages up to its native DLQ limit. Disable Faro at build time and redeploy frontend; already loaded pages may still send until withdrawal/reload, so emergency collector revocation/disablement requires a separate approved action. Never automatically replay DLQ data.

## Cost and remaining scope

Queue and DLQ retention are currently 24 hours. Proposed batch size 10, max concurrency 2, max retries 4. The 60 KiB raw bound becomes approximately 82 KB encoded, below Cloudflare's 128 KB message limit but above its 64 KB operation billing unit for maximum-sized messages. Successful small messages normally consume three operations, large envelopes up to six; retries and DLQ add operations. Confirm shared account free/paid allowances, Worker CPU budget and Grafana usage before activation. Do not add paid capacity automatically. Native observability export, full SDK/collector interoperability, production automatic application measurement activation and supported-target Pyroscope profiling remain independent work. Development automatic log/gauge emission and the isolated k6 benchmark have passed.

References: [Cloudflare secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Queues limits](https://developers.cloudflare.com/queues/platform/limits/), [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/), [Grafana runbook](grafana-cloud.md).
