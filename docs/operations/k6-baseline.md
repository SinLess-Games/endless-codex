# Phase 2.4 local k6 performance baseline

Run the existing Vite/Worker development server with `pnpm dev`, then run
`k6 run tests/performance/api-baseline.js` in a separate terminal with k6 installed.

The script targets `http://127.0.0.1:5173/api/v1/health` by default. A local-only
override such as `BASE_URL=http://localhost:5173 k6 run tests/performance/api-baseline.js`
is permitted. Remote hosts and production environments are deliberately rejected.

The baseline is intentionally small: two virtual users for twenty seconds,
read-only GET requests, p95 latency below 500 ms, fewer than 1% HTTP failures
and more than 99% successful checks. These are **provisional development
thresholds**, not production SLOs or proven performance results. The health
endpoint measures infrastructure liveness only, not database readiness or
character/campaign behavior. k6 is an external CLI, not a runtime dependency.

Do not run load tests against production without separate authorization and
capacity review. Record local machine, runtime, date, and k6 output when
comparing regressions. A passing local baseline does not validate Cloudflare
edge performance, Grafana ingestion or browser tracing.
