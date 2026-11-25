# Endless Codex

Endless Codex is an early-stage web and desktop application built with React, Vite, Cloudflare Workers, Hono and Tauri.

## Development

Install Node.js and pnpm (the workspace uses pnpm 11+ build approvals). For desktop development, install Rust 1.90 or newer and the [Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:5173. The starter screen uses the legacy Hono GET /api/ endpoint. Versioned liveness and version endpoints are implemented; tRPC, persistence and authentication are not yet wired.

## Commands

| Command              | Purpose                                                |
| -------------------- | ------------------------------------------------------ |
| pnpm dev             | Start frontend and local Worker development            |
| pnpm typecheck       | Type-check project references                          |
| pnpm build           | Type-check and build                                   |
| pnpm lint            | Run ESLint                                             |
| pnpm test:foundation | Run focused shared contract and HTTP application tests |
| pnpm format:check    | Check formatting                                       |
| pnpm check           | Build, lint and perform a Wrangler deployment dry run  |
| pnpm cf:typegen      | Regenerate Worker types (cf-typegen is an alias)       |
| pnpm preview         | Preview the built application                          |
| pnpm tauri:dev       | Start desktop development                              |
| pnpm tauri:build     | Build the desktop application                          |
| pnpm tauri:info      | Inspect the native toolchain                           |

On NixOS, use an environment providing the required native libraries, including liblzma where necessary. No root Nix shell is currently checked in.

## Architecture

- src/shared: runtime-independent application constants and API schemas.
- src/ui: React frontend and global styles.
- src/components/ui: shared shadcn-style components.
- src/lib: frontend utilities and planned tRPC integration.
- src/worker: Hono Worker and planned tRPC routers.
- src-tauri: native desktop shell.

The web application uses same-origin API calls. Packaged desktop API routing and CORS still need implementation and verification. The desktop CSP permits connections to the planned production origin, but that alone does not configure an API client.

## Environment and deployment

Copy example environment files only when needed. Never put secrets into VITE_* variables or commit .env or .dev.vars files.

The intended production Worker is endless-codex, with custom domain https://endless-codex.com. The domain must be available in the target Cloudflare account before deployment. No production deployment is implied by this configuration. Run pnpm deploy only after explicit approval and confirmation of the target account and domain.

See [AGENTS.md](AGENTS.md) for Cloudflare-specific engineering instructions.

## Backend foundation planning

See [Phase 2 roadmap](docs/roadmap/phase-02.md) and [architecture decisions](docs/decisions/README.md). Phases 2.2 and 2.3 wire Hono, validate per-request configuration, and implement centralized typed errors and cooperative request deadlines. Run `pnpm test:foundation` for the Node-based contract and HTTP tests. This harness does not exercise the actual Cloudflare asset router; verify that separately using local development and the Worker dry run.

The parser accepts optional `APP_ENV` and `LOG_LEVEL` bindings, defaults to production/info, and rejects invalid values without disclosing them. To opt into local development defaults, copy `.dev.vars.example` to `.dev.vars` only if it does not already exist, or merge the two non-secret fields into your existing ignored file. No required runtime bindings were added to Wrangler; regenerate types with `pnpm cf:typegen` if your local binding configuration changes. Do not put secrets in `VITE_*` variables.

See [HTTP API v1](docs/api/v1/system.md) for routes and smoke checks. See [request lifecycle](docs/architecture/request-lifecycle.md) and [error codes](docs/api/error-codes.md). Phase 2.4 adds structured request logging and measurement events with a native trace adapter. See [observability architecture](docs/architecture/observability.md) and [Grafana Cloud activation](docs/operations/grafana-cloud.md). Grafana destinations, recording-rule installation and Faro SDK/consent wiring remain pending; dual retention and a Faro measurement policy are committed. No production export is enabled. CORS, rate limiting, tRPC, authentication and durable jobs remain later milestones. Run `pnpm cf:typegen` to refresh generated runtime types after the request-signal compatibility flag change. The application version comes from package.json.

For observability configuration, see [Grafana Cloud activation](docs/operations/grafana-cloud.md). Keep the public `.env` Faro fields separate from local `.dev.vars` and the optional ignored `config/observability/grafana.env` operator credentials. Native Cloudflare export uses dashboard destinations, not Worker secret bindings. Faro SDK installation and staging activation are still pending.
