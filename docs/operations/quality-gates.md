# Phase 2 quality gates

## Local checks

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:coverage
pnpm build
pnpm test:worker
pnpm exec playwright install chromium --only-shell
pnpm test:browser
pnpm test:native
pnpm audit --audit-level high
pnpm exec wrangler deploy --dry-run
pnpm db:check
pnpm db:verify:sqlite
```

Install the platform prerequisites from the Tauri packaging runbook and Playwright documentation. On Linux, the Rust tests require WebKitGTK 4.1 and GTK development libraries. The browser smoke accepts a local Chromium executable through TRPC_TEST_CHROMIUM or FARO_TEST_CHROMIUM for nonstandard environments. No test should use production data or real export credentials.

The separate Faro consent smoke needs a synthetic build with VITE_FARO_ENABLED=true, VITE_FARO_URL=https://faro-collector-example.grafana.net/collect/local-smoke and VITE_FARO_ENVIRONMENT=test. Run node scripts/observability/verify-faro-browser.mjs after that build and restore the normal build afterwards. The smoke intercepts all browser traffic. Never distribute the synthetic build.

## Coverage and test scope

ADR-010 current global thresholds (approved December 5, 2026): 85% each for statements, functions, lines and branches. The original Phase 2 thresholds were 80% statements/functions/lines and 75% branches. V8 coverage includes all Worker/shared TypeScript and the frontend observability and typed transport modules. React rendering is tested separately in Chromium; Rust has its own tests. Empty placeholders and type-only modules have no executable statements and are not manually excluded. HTML and machine-readable coverage reports are ignored build artifacts under coverage/. Coverage is a regression gate, not a proof of correctness or whole-repository coverage.

The local Worker smoke suite includes the Phase 2.11 named Cache API and generated static header verification. It uses the built application and isolated Miniflare/workerd instances with mocked network/queue delivery and temporary bindings. The browser suite tests the actual typed React transport, simulated packaged desktop CSP/origin, and consent behavior. The native Rust tests cover shell configuration, not installed WebView execution. The prior k6 low-rate benchmark remains local evidence, not hosted capacity proof.

## Security and toolchain

The npm dependency audit blocks high and critical advisories. TypeScript ESLint 8.74.0 removes one of the three remaining moderate findings from Phase 2.5; two moderate findings remain in Drizzle Kit's legacy esbuild loader and shadcn's ts-morph/minimatch chain. Track upstream compatible fixes rather than force major overrides. The unfiltered audit remains nonzero. Existing OpenTelemetry peer warnings are unchanged. Keep dev servers local and avoid untrusted globs.

The checksum-pinned TruffleHog 3.100.1 scan used the existing CI policy (--only-verified, --fail, --no-update). Zero verified secrets were found in the scanned Git history. This does not prove absence of unverified or rotated credentials. Never print scanner payloads or scan ignored local secret files. Do not rewrite published history automatically.

Local verification used Node 24.21.0, pnpm 10.34.9, Rust 1.98.1, WebKitGTK 2.54.0 and GTK 3.24.52; the project pins Node 22 and Rust 1.90. The Linux locked Cargo dependency graph declares no MSRV above 1.90, but this is not a pinned compiler test. GitHub CI remains the pinned-toolchain gate.

## Release gates

The PR workflow enforces coverage, local Worker integration, browser tests, locked Linux native tests and dry-run checks for non-doc changes. The release source workflow also enforces coverage; packaging remains release-only. The security workflow retains its separate dependency and secret-history gate. No branch protection rules, credentials, deployment routes or live resources were changed. Latest-head GitHub CI, actual hosted Worker behavior (including disconnects), packaged native execution, production observability activation and final release review remain separate gates.

## Dependency security follow-up, November 30, 2026

The Phase 3 review moved existing Sharp/Undici overrides to pnpm-workspace.yaml so newer pnpm versions do not silently drop them. The scoped legacy esbuild override and shadcn patch update resolved the remaining moderate findings. A frozen install and unfiltered audit using pinned pnpm 10.34.9 found no known vulnerabilities. Database and shadcn tooling checks, TypeScript, lint, build, foundation and Worker/browser regression checks passed with the updated dependency set. Continue using the pinned pnpm version in CI; the local Node version differs from the pinned Node version. Re-run audits as advisories change.
