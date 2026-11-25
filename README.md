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

## Checks

```bash
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:foundation
pnpm build
```

## Documentation

- [docs/](docs/)
- [Contributing](.github/CONTRIBUTING.md)
- [Security policy](.github/SECURITY.md)
- [AGENTS.md](AGENTS.md)
