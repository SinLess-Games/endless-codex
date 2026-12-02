# Third-party software notice preparation (DRAFT)

This is a reproducible inventory and collection plan, not a completed third-party notice or legal clearance. Game content licensing is separate.

## Lockfile baseline

- Repository revision inspected: `be77fad13bf42b165c3917d36ee405a2f958902e` (version 0.1.0).
- pnpm-lock.yaml Git blob: `86485c9a41d48aae4b9f14edd73175702c14f9bb`.
- src-tauri/Cargo.lock Git blob: `ead7b71930ce4e6703c01e6a41c1bd177bcecc50`.
- [Inventory](./software-dependency-inventory.tsv): 754 npm lockfile package records and 439 third-party Rust lockfile package records (excluding the local application crate). Counts are distinct package records from the pnpm packages section and sourced Cargo lockfile entries, not peer-context snapshot counts. These include development, build, optional and platform-specific dependencies and do not prove that all packages are shipped.
- Package versions are resolved from the checked-in lockfiles. License identifiers, exact copyright notices, license texts and actual artifact inclusion are unverified. An inventory row is not a permission grant. Phase 3.2 verified the installed Inter Variable 5.3.0 package license (OFL-1.1); its full notice is included at [public/licenses/inter-OFL.txt](../../public/licenses/inter-OFL.txt). This narrow verification does not clear the rest of the inventory.

### Direct JavaScript dependencies

| Package                     | Locked version | Manifest category |
| --------------------------- | -------------- | ----------------- |
| @fontsource-variable/inter  | 5.3.0          | dependency        |
| @grafana/faro-web-sdk       | 2.15.0         | dependency        |
| @grafana/faro-web-tracing   | 2.15.0         | dependency        |
| @hono/trpc-server           | 0.4.2          | dependency        |
| @tailwindcss/vite           | 4.3.5          | dependency        |
| @tanstack/react-query       | 5.108.3        | dependency        |
| @tauri-apps/api             | 2.12.5         | dependency        |
| @trpc/client                | 11.29.7        | dependency        |
| @trpc/server                | 11.29.7        | dependency        |
| @trpc/tanstack-react-query  | 11.29.7        | dependency        |
| class-variance-authority    | 0.7.1          | dependency        |
| clsx                        | 2.1.1          | dependency        |
| cn                          | 0.5.2          | dependency        |
| drizzle-orm                 | 0.45.4         | dependency        |
| hono                        | 4.13.23        | dependency        |
| lucide-react                | 1.78.0         | dependency        |
| radix-ui                    | 1.8.1          | dependency        |
| react                       | 19.2.1         | dependency        |
| react-dom                   | 19.2.1         | dependency        |
| shadcn                      | 4.23.0         | dependency        |
| tailwind-merge              | 3.7.1          | dependency        |
| tailwindcss                 | 4.3.5          | dependency        |
| tw-animate-css              | 1.4.0          | dependency        |
| zod                         | 4.6.7          | dependency        |
| @cloudflare/vite-plugin     | 1.52.1         | development       |
| @cloudflare/vitest-plugin   | 1.9.0          | development       |
| @eslint/js                  | 9.39.1         | development       |
| @playwright/test            | 1.65.1         | development       |
| @tauri-apps/cli             | 2.12.6         | development       |
| @types/node                 | 24.10.1        | development       |
| @types/react                | 19.2.7         | development       |
| @types/react-dom            | 19.2.3         | development       |
| @vitejs/plugin-react        | 5.1.1          | development       |
| @vitest/coverage-v8         | 5.1.1          | development       |
| drizzle-kit                 | 0.31.11        | development       |
| eslint                      | 9.39.2         | development       |
| eslint-config-prettier      | 10.1.8         | development       |
| eslint-plugin-react-hooks   | 7.0.1          | development       |
| eslint-plugin-react-refresh | 0.4.24         | development       |
| globals                     | 16.5.0         | development       |
| prettier                    | 3.10.1         | development       |
| typescript                  | 5.9.3          | development       |
| typescript-eslint           | 8.74.0         | development       |
| vite                        | 7.3.8          | development       |
| vitest                      | 5.1.1          | development       |
| wrangler                    | 4.166.0        | development       |

### Direct Rust dependencies

| Crate            | Locked version | Manifest category |
| ---------------- | -------------- | ----------------- |
| log              | 0.4.35         | dependency        |
| serde            | 1.0.229        | dependency        |
| serde_json       | 1.0.154        | dependency        |
| tauri            | 2.12.7         | dependency        |
| tauri-build      | 2.7.6          | build             |
| tauri-plugin-log | 2.10.2         | dependency        |

## Collection on the actual release checkout

Use the release commit (not necessarily the baseline above); regenerate the inventory whenever the lockfiles change. Run from the repository root with the project's pinned toolchain and package registry access. The following commands are preparation steps, not executed in this review.

```sh
pnpm install --frozen-lockfile
mkdir -p release-license-evidence
pnpm licenses list --json > release-license-evidence/npm-all.json
pnpm licenses list --prod --json > release-license-evidence/npm-production.json
cargo metadata --manifest-path src-tauri/Cargo.toml --locked --format-version 1 > release-license-evidence/cargo-all.json
```

For each actual Rust target and feature combination, also run `cargo metadata` with the corresponding `--filter-platform` and feature flags, and examine the resolved dependency graph. See the [pnpm license command](https://pnpm.io/cli/licenses) and [Cargo metadata documentation](https://doc.rust-lang.org/stable/cargo/commands/cargo-metadata.html).

Inspect the exact package archives and crate sources: collect applicable LICENSE, COPYING, COPYRIGHT, NOTICE, font license files and other required material. SPDX declarations and registry metadata are leads, not substitutes for actual notices; resolve missing, custom, conflicting and dual-license terms. Use the applicable license branch only after documenting the choice. Include required source code or offers where applicable.

Review actual Vite bundles, worker artifacts, desktop/mobile packages and any generated or copied assets. Do not assume dev-only tools are never distributed: generated code, runtime helpers and vendored assets can carry obligations. Include fonts (notably Inter), icons, bundled native libraries, runtime or installer redistributables and platform-specific components even if absent from lockfile inventories. Record version, artifact/channel, license expression, chosen license, source URL, exact notices and evidence hash for each shipped component.

Produce a reviewed third-party notices bundle for each distribution, including complete required license texts and copyright/NOTICE records, make it accessible in the app and installer/archive as applicable, and archive evidence with the release. Do not publish this draft or raw inventory as if it were the required notices.
