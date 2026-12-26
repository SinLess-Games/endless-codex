# API security foundation (Phase 2.5)

The API is currently public except for the dedicated machine-only OTLP collector. This is defense in depth, not authentication or authorization. Do not ship cookie sessions before Phase 6 session-bound CSRF and secure cookie enforcement.

## Verification

```sh
pnpm build
node scripts/security/verify-local.mjs
pnpm test:foundation
pnpm audit --audit-level high
pnpm exec wrangler deploy --dry-run
```

The runtime smoke test uses the actual bundled Worker, ephemeral local native rate limiters with intentionally small quotas, and prohibited external network access. It checks ordinary API response headers and no-store caching, CORS and preflight, both approved Tauri origin strings, CSRF origin screening, actual byte caps, encoded tRPC batch accounting, separate health limits and missing/invalid binding or configuration behavior. It does not exercise a packaged WebView or real edge enforcement.

The Cloudflare account inventory was reviewed November 28, 2026. Current settings of the four returned Worker scripts showed no overlap with the configured rate-limit IDs 1001/1002. This is a point-in-time check; repeat against all relevant scripts and versions immediately before activation. Use the actual edge IP signal only, never forwarded identity claims. The edge documentation notes that same-zone Worker subrequests may affect CF-Connecting-IP, so review trusted Worker callers and WAF policy before relying on hosted quotas. Native counters are approximate/location-local and not strict quotas.

The API body limit is 1 MiB, smaller than the zone-level upload limit. Rate limiting occurs before reading ordinary API bodies. Body reading is bounded, uses the request deadline and rejects invalid or inconsistent lengths; connection framing is still enforced by the hosting HTTP stack. The separate machine-only OTLP route keeps its smaller payload cap and dedicated authorization. Preflight is handled before ordinary body/limit middleware. CORS and origin screening are not identity proofs. API security headers do not constitute a CSP or HSTS policy for HTML assets.

## Dependency review

The November 28, 2026 npm advisory audit reported 20 low/moderate findings before the targeted Hono upgrade. Pinning Hono 4.13.23 resolved its reported findings without changing unrelated dependencies. The follow-up audit reports zero high/critical and three moderate dependency findings affecting two tooling packages: esbuild through Drizzle Kit's loader and minimatch through TypeScript ESLint/shadcn tooling. The configured high-severity CI gate passes; the unfiltered audit still exits nonzero. Do not force unsupported major transitive overrides; resolve via compatible parent dependency updates and verify tooling in Phase 2.10. Phase 2.10 updated TypeScript ESLint to 8.74.0, eliminating its minimatch advisory. The remaining two moderate findings are through the Drizzle Kit legacy esbuild loader and shadcn ts-morph/minimatch; the high/critical gate still passes. Avoid exposing development servers and using untrusted globs. This is not a claim of zero vulnerabilities.

## Hosted release checklist

- Validate deployed Worker edge identity, missing/failing binding behavior, and both rate-limit namespaces with controlled traffic; review WAF policies and quotas separately.
- Verify real packaged Tauri WebViews, hosted CSP, CORS and asset headers; never enable credentialed cross-origin requests by default.
- Review dependency audit, verified-secret scan and latest CI before merging. The full scan and broader browser/package tests are Phase 2.10 quality gates.
- Keep authentication, trusted identity, CSRF tokens and secure cookies in the separately approved Phase 6 scope.

Official references: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [native rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/), [Cloudflare HTTP headers](https://developers.cloudflare.com/fundamentals/reference/http-headers/), [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/). No live configuration was changed.

## Phase 4.11 hardening and incident response requirements

The owner approved edge rate limiting, bot protection, API abuse monitoring, regular dependency updates and incident response runbooks. Preserve the existing private GitHub security advisory channel, authentication and authorization requirements, and privacy-safe observability. These are target requirements, not confirmation of live edge enforcement or an exercised incident response process.

The proposed runbook structure for implementation is: detect and triage; assign an authorized incident lead; contain and preserve minimal necessary evidence; remediate and verify; recover through approved release procedures; assess required notifications; and record a post-incident review with corrective actions. Include scenarios for suspected credential compromise, abusive API traffic, dependency vulnerabilities, unauthorized data access and billing/credit anomalies. Do not publish vulnerability details or personal information in ordinary public bug reports. Finalize incident ownership, severity criteria, contact paths, response targets, notification requirements and exercise procedures before release. Preserve the existing published security reporting policy.
