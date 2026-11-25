# Endless Codex

This repository is an AI-driven text RPG for web, desktop and mobile, built with Tauri, Vite and React, plus a Cloudflare Worker API. The current foundation targets web and desktop. Mobile and AI gameplay come in later phases.

Follow the conventions below when you change this repo. Read [README.md](README.md) and [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md) before opening a PR.

## Stack

- Web client: Vite and React (`src/ui`, `vite.config.ts`).
- Desktop shell: Tauri (`src-tauri`, `pnpm tauri:dev` / `pnpm tauri:build`).
- API: a Cloudflare Worker (`wrangler.json` `main` is `./src/worker/index.ts`). `createApp()` in `src/worker/app.ts` builds a Hono app and mounts tRPC with `@hono/trpc-server` at `/api/v1/trpc`. See [ADR-011](docs/decisions/ADR-011-trpc-on-hono.md). Only the `system` router is mounted. Domain routers exist as empty files and are not exported.

## Scripts and verification

There is no single script that runs the full PR check list. Before you open or update a PR, run the suite from the README and PR template:

```bash
pnpm typecheck
pnpm lint
pnpm format:check
pnpm test:foundation
pnpm build
```

`pnpm check` is narrower: `pnpm build && pnpm lint && wrangler deploy --dry-run`.

Other scripts: `pnpm dev` (web app and local Worker), `pnpm preview`, `pnpm cf:typegen` (alias `pnpm cf-typegen`), `pnpm lint:fix`, `pnpm format`, `pnpm tauri:dev`, `pnpm tauri:build`, `pnpm tauri:info`. `pnpm deploy` runs `wrangler deploy` and needs explicit approval. After binding changes, run `pnpm cf:typegen` and commit `worker-configuration.d.ts`.

Toolchain versions are pinned. `package.json` sets `engines` (Node.js 22.x, pnpm 10.34.9) and `packageManager` (`pnpm@10.34.9`), `.nvmrc` is `22`, and `rust-toolchain.toml` pins Rust 1.90. CI reads these pins instead of hard-coding versions.

## Branches and commits

- Branch from `master`. Name the branch `<type>/<issue number>-<short-name>`.
- Use Conventional Commits (`feat`, `fix`, `docs`, `chore`, `ci`, `refactor`, `test`, `perf`, `build`, `style`, `revert`). Imperative, lowercase summary, no trailing period. The PR title must be a conventional commit subject because it becomes the squash commit message. There is no commitlint config in this repository.
- Do not force-push a branch someone else may have pulled, and never force-push after review has started. Push new commits instead.
- Keep history fast-forward only. Do not rewrite published history.
- Humans merge. Bots, contributors and reviewers never merge. PRs are squash-merged by Tim only.
- Link an issue with `Closes #N` or `Related to #N`, or a maintainer may add `no-issue`. Do not bump dependencies by hand in a feature PR unless the change needs it.

A draft `master` ruleset at `.github/rulesets/master-protection.json` would block force-pushes and require linear history (squash or rebase). It is not applied.

## CI and security

- Pin GitHub Actions to a commit SHA, not a floating tag. `.github/workflows/housekeeping.yml`, `.github/workflows/stale.yml` and `.github/workflows/phase-2-checks.yml` all do this.
- Use least-privilege `permissions`. Workflows start from `permissions: {}` or `contents: read` and grant write only on the jobs that need it.
- Use `GITHUB_TOKEN` only. Do not add other tokens or repository secrets to workflows. Housekeeping and stale workflows document this.
- Never commit secrets, tokens or real user data, and never put secrets in `VITE_*` variables (those values ship in the browser bundle). Copy `.env.example` or `.dev.vars.example` only when needed, and never commit `.env` or `.dev.vars`.
- Report vulnerabilities privately through GitHub security advisories, not in issues, PRs or discussions. See [.github/SECURITY.md](.github/SECURITY.md).

`.github/workflows/phase-2-checks.yml` runs typecheck, lint, format:check, test:foundation, build and a Wrangler dry run on PRs to `master`. `.github/workflows/housekeeping.yml` handles assignment, labels, milestones, `security-scan` (pnpm audit and a verified-secret history scan) and `require-linked-issue`.

## CSRF and origin

The implemented guard is `csrfOriginGuard` in `src/worker/middleware/csrf-origin.ts`, mounted in `src/worker/app.ts`. It is an origin check, not session-bound CSRF tokens. See [ADR-014](docs/decisions/ADR-014-csrf-origin.md) and issue #4.

- The guard applies only to API paths. GET, HEAD and OPTIONS skip it.
- Every other API method needs a positive same-origin or allowlisted-origin signal, or the response is 403 `{ "error": "Forbidden" }`.
- The allowlist is `https://endless-codex.com`, `tauri://localhost` and `http://tauri.localhost`. In `development` and `test` only, the request's own `http` or `https` origin on `localhost`, `127.0.0.1` or `[::1]` is added.
- If `Origin` is present, it is authoritative and must be on the allowlist. The literal value `null` is never trusted. `Sec-Fetch-Site: cross-site` is allowed only for the two Tauri origins. `same-site` is not treated as same-origin.
- If `Origin` is absent and `Referer` is present, that Referer must parse to an allowlisted origin (no userinfo). A bad Referer fails even when `Sec-Fetch-Site` is `same-origin`.
- If `Origin` is absent and `Sec-Fetch-Site` is `same-origin`, the request continues. Otherwise an allowlisted Referer may pass under the cross-site rule. Any other unsafe request is 403.
- There is no missing-Origin exemption for curl or the test harness. Session-bound CSRF tokens and `SameSite` cookies are not implemented. They belong to Phase 2.7 and issue #4. Cookie sessions must not ship on this check alone.

## Architecture decisions

ADRs live in [docs/decisions/](docs/decisions/). The index is [docs/decisions/README.md](docs/decisions/README.md). Accepted decisions specify target behavior, not proof of implementation. Current ADRs are ADR-001 through ADR-015. Later ADRs use Status, Context, Decision, Consequences and Implementation scope. There is no ADR template and no written process for proposing or accepting a new ADR. Do not treat an accepted ADR as evidence that the behavior is fully implemented. Check the Status and Implementation scope sections, and the [Phase 2 roadmap](docs/roadmap/phase-02.md).

## Content licensing

Game content must be original or licensed under the SRD or OGL only. Do not use Wizards of the Coast Product Identity. Open Game License material needs its Section 15 attribution.

## Links

- [README.md](README.md)
- [.github/CONTRIBUTING.md](.github/CONTRIBUTING.md)
- [.github/SECURITY.md](.github/SECURITY.md)
- [docs/decisions/](docs/decisions/)
