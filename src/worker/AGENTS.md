# Cloudflare Worker Agent Instructions

These rules apply to `src/worker/**`. Also follow the repository-level [AGENTS.md](../../AGENTS.md), accepted ADRs in `docs/decisions/`, and relevant current Cloudflare documentation. This file does not authorize deployments or infrastructure changes.

## Implementation boundaries

- The Worker entry point is `src/worker/index.ts`; `createApp()` in `app.ts` registers Hono middleware and tRPC on the same Worker. Preserve middleware order and the versioned `/api/v1/trpc` contract.
- Keep each request's context, logger, deadlines, and cancellation signal isolated. Avoid process-global mutable request state; propagate abort signals to cooperative I/O and recheck deadlines before side effects.
- Validate untrusted input with the shared Zod DTOs. Return sanitized typed errors; do not expose secrets, raw input, exception stacks, or internal causes. Do not invent authentication, authorization, storage bindings, or domain procedures.
- Keep web same-origin requests separate from Tauri's hosted-API requests. CORS, origin checks, and headers are not authentication. Session-bound CSRF protection is still pending; never treat the current origin guard as sufficient for cookie sessions.
- Keep the default 1 MiB API body limit and maximum of 10 tRPC procedures per batch unless a documented ADR change authorizes different behavior. Count batch operations for rate limiting.

## Before changing Cloudflare services or APIs

1. Read the current official [Workers docs](https://developers.cloudflare.com/workers/), [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/), and the relevant service documentation. This requirement covers Workers, KV, R2, D1, Durable Objects, Queues, Vectorize, Workers AI, Workflows, and Agents SDK.
2. Check the relevant product's `/platform/limits/` page; for Workers use [Workers limits](https://developers.cloudflare.com/workers/platform/limits/). Distinguish request/CPU/memory/subrequest quotas and plan restrictions from our own API budgets.
3. Read the applicable Durable Objects or Workflows best practices before adding durable coordination or jobs. Discuss costs, concurrency, data lifecycle, retries, consistency, and migration requirements before introducing paid resources.
4. For Node imports, check [Workers Node.js compatibility](https://developers.cloudflare.com/workers/runtime-apis/nodejs/) and the actual configured compatibility date and flags. A passing Node test is not Worker runtime proof.
5. Inspect `wrangler.json` and generated `worker-configuration.d.ts` before changing bindings. After any actual Wrangler binding change, run `pnpm cf:typegen`, inspect and commit the generated changes. Do not hand-edit generated Worker types.

## Rate limiting, security, and observability

- Native rate-limit `namespace_id` values are account-unique identifiers specified in Wrangler config, not separately provisioned KV-like namespaces. Before activation check they do not collide with another application's namespace. Cloudflare counters are location-local and approximate; never use them as billing-grade totals.
- Production/staging missing rate-limit bindings must fail closed. Do not trust `X-Forwarded-For` or unauthenticated user-supplied identity as a limiter key. Preserve safe preflight, CORS, origin enforcement, and input limits.
- Logs and traces accept only reviewed, bounded fields. Do not log request bodies, credentials, cookies, full URLs, query strings, IP addresses, user identifiers, or raw exceptions. Cloudflare-generated metadata may still need privacy review.
- Cloudflare-native logs/metrics and Grafana Cloud Loki/Tempo/Prometheus/Faro are distinct pipelines. No external export or tracing should be assumed active without verified destination configuration. Keep backend secrets in Cloudflare secrets or ignored `.dev.vars`, never in `VITE_*`, committed files, or ordinary public Wrangler vars.
- Review sampling, retention, cardinality, consent, failure handling, and ingestion cost before enabling external telemetry. Read `docs/architecture/observability.md` and `docs/operations/grafana-cloud.md`.

## Verification and deployment safety

Run appropriate repository checks, including `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test:foundation`, `pnpm build`, and `pnpm exec wrangler deploy --dry-run`. Regenerate types after binding changes. Add targeted tests for new API and security behavior.

Use Wrangler's local development tools and Cloudflare DevTools/Local Explorer when investigating runtime behavior; test actual Worker semantics separately from the Node Hono request harness. For packaged Tauri behavior, validate desktop WebView origins and CSP on the target platform.

A dry run is not a deployment. Never invoke `pnpm deploy`, change live routes/DNS, activate monitoring destinations, provision paid services, or modify production data without explicit owner approval and a specified target. Do not merge PRs on the owner's behalf.
