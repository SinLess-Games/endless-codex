# Endless Codex

Endless Codex is an early-stage web and desktop application built with React, Vite, Cloudflare Workers, Hono and Tauri.

## Development

Install Node.js and pnpm (the workspace uses pnpm 11+ build approvals). For desktop development, install Rust 1.90 or newer and the [Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open http://localhost:5173. The current starter screen demonstrates the Hono GET /api/ endpoint. The tRPC files are placeholders; persistence and authentication are not yet configured.

## Commands

| Command              | Purpose                                               |
| -------------------- | ----------------------------------------------------- |
| pnpm dev             | Start frontend and local Worker development           |
| pnpm typecheck       | Type-check project references                         |
| pnpm build           | Type-check and build                                  |
| pnpm lint            | Run ESLint                                            |
| pnpm test:foundation | Run focused shared contract and environment tests     |
| pnpm format:check    | Check formatting                                      |
| pnpm check           | Build, lint and perform a Wrangler deployment dry run |
| pnpm cf:typegen      | Regenerate Worker types (cf-typegen is an alias)      |
| pnpm preview         | Preview the built application                         |
| pnpm tauri:dev       | Start desktop development                             |
| pnpm tauri:build     | Build the desktop application                         |
| pnpm tauri:info      | Inspect the native toolchain                          |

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

See [Phase 2 roadmap](docs/roadmap/phase-02.md) and [architecture decisions](docs/decisions/README.md). Phase 2.1 introduces shared API contracts and a Worker-only configuration parser; HTTP/tRPC routing and runtime enforcement are not wired yet. The parser accepts optional APP_ENV and LOG_LEVEL fields from a binding-like object, defaults to production/info and rejects invalid values without disclosing them. No Wrangler bindings have been changed; local or deployed binding configuration and generated types must be added together when this parser is wired in Phase 2.2. Use the shared application version exported from package.json rather than duplicating version strings.
