# Endless Codex

Endless Codex is an AI-driven text RPG for web, desktop and mobile, built with Tauri, Vite and React, plus a Cloudflare Worker API.

The current foundation targets web and desktop. Mobile and AI gameplay come in later phases.

## Repository layout

| Path             | Purpose                                        |
| ---------------- | ---------------------------------------------- |
| `src/ui`         | React frontend                                 |
| `src/components` | Shared UI components                           |
| `src/lib`        | Frontend utilities                             |
| `src/shared`     | Shared constants and API schemas               |
| `src/worker`     | Cloudflare Worker API                          |
| `src-tauri`      | Tauri native shell                             |
| `docs/`          | Roadmap, architecture, API and operations docs |
| `tests/`         | Foundation and project tests                   |

## Prerequisites

`package.json` pins Node.js 22.x and pnpm 10.34.9 (`engines` and `packageManager`), `.nvmrc` pins Node.js 22, and `rust-toolchain.toml` pins Rust 1.90. Desktop development additionally requires the [Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/).

## Setup

```bash
pnpm install --frozen-lockfile
```

Copy `.env.example` or `.dev.vars.example` only if you need local config, and never commit `.env` or `.dev.vars`. Do not put secrets in `VITE_*` variables.

## Development

```bash
pnpm dev          # web app and local Worker (http://localhost:5173)
pnpm tauri:dev    # desktop development
pnpm tauri:build  # package the desktop app
pnpm preview      # preview the production frontend build
```

For the isolated Phase 3 interface gallery, run `pnpm exec vite --config scripts/ui/preview.config.mts`. See the [Phase 3 implementation and review](docs/ui/phase-03-final-review.md) for preview links and limitations.

## Native packages

Tauri 2 package checks are configured for **Windows, Linux, macOS, Android and iOS**. Windows uses NSIS/MSI, Linux uses Debian/AppImage, macOS uses a universal DMG, and Android uses a debug APK for device testing. The iOS CI target validates an **unsigned simulator** build only; an installable iPhone IPA requires Apple Developer signing/provisioning.

See [Tauri packaging and signing](docs/operations/tauri-packaging.md) for prerequisites, local `pnpm tauri:desktop:*` and `pnpm tauri:android:*`/`pnpm tauri:ios:*` commands, GitHub Actions artifacts and verification. Packaging is triggered only by an already published release/prerelease; a separate manual workflow attaches verified test assets. Neither deploys services. Mobile gameplay and responsive UI still require separate validation.

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:coverage
pnpm build
pnpm test:worker
pnpm test:browser
pnpm test:native
pnpm exec wrangler deploy --dry-run
```

Install browser/native prerequisites and follow the [quality-gate runbook](docs/operations/quality-gates.md). The backend foundation is locally verified, not deployed. See [Phase 2 release review](docs/operations/phase-2-release-review.md) for merge and release gates.

## Documentation

- [docs/](docs/)
- [Phase 3 UI specification](docs/ui/phase-03-ui-specification.md), [roadmap](docs/roadmap/phase-03.md) and [design system preview](docs/ui/design-system.md), [public website](docs/ui/public-website.md)
- [Contributing](.github/CONTRIBUTING.md)
- [Security policy](.github/SECURITY.md)
- [AGENTS.md](AGENTS.md)
