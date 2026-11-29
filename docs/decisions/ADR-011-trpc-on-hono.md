# ADR-011: tRPC on Hono in the Cloudflare Worker

**Status:** Accepted. The system router is implemented on this branch.

## Context

The Worker entry is `src/worker/index.ts`, which exports the Hono app built by `createApp()` in `src/worker/app.ts`. Wrangler sets `main` to `./src/worker/index.ts`. Versioned HTTP routes for health and version already exist (ADR-001). Procedure calls need one typed contract the React client can share, on the same Worker, without a second runtime.

## Decision

Mount tRPC on that Hono app with `@hono/trpc-server`.

- The adapter is registered at `API_PATHS.trpc` (`/api/v1/trpc`). A method other than GET or POST returns 405 before the tRPC parser runs.
- `createContext` passes the Hono request context (`c.get("requestContext")`).
- `src/worker/trpc/root.ts` mounts only `system`. `system.ping` and `system.version` validate input and output with the shared Zod DTOs and call `ctx.deadline.throwIfAborted()`.
- The error formatter in `src/worker/trpc/trpc.ts` returns a fixed client-safe message, the tRPC code, the HTTP status, and `requestId`. It does not copy `error.cause` or the rest of `shape.data`.
- `src/ui/lib/trpc.ts` calls the API with `httpBatchLink`. The browser and Vite development WebViews use the same-origin path. `isTauri()` switches the URL to `https://endless-codex.com/api/v1/trpc` only for a non-development build. The public client omits ambient credentials and uses the shared ten-procedure batch bound.
- Files for auth, campaigns, characters, inventory, dungeon master, and settings under `src/worker/trpc/routers/` are empty and are not exported from `src/worker/trpc/routers/index.ts`. `src/lib/trpc/client.ts`, `src/lib/trpc/provider.tsx`, `src/worker/trpc/context.ts`, `src/worker/trpc/init.ts`, and `src/worker/trpc/router.ts` are empty. The wired client is `src/ui/lib/trpc.ts`.

## Consequences

One Worker serves the versioned HTTP routes and tRPC. A batch path is rate-limit weighted by procedure count (ADR-002, ADR-013). Domain procedures do not exist until those routers are implemented and mounted. Unexpected procedure errors stay on the safe-message list from the formatter, which is separate from the HTTP catalog in `src/worker/lib/errors/catalog.ts` (ADR-005).

## Implementation scope

The Hono adapter and system procedures are on this branch. A manual React diagnostic and the local Worker/browser integration smoke test verify typed ping/version, batching, sanitized errors and connection recovery. A Chromium desktop-origin/CSP simulation verifies the production URL selection without contacting production; native packaged WebViews remain separate release gates. Auth, authorization, and domain routers are later milestones.
