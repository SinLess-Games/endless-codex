# Request lifecycle

Phase 2.3 introduces one immutable request-context wrapper per API request, server-generated correlation ID, trusted environment config, request and binding references, optional Worker execution context, start timestamp, supported API version (or null), and a cooperative deadline/signal. It does not log or serialize the context itself; bindings and request headers may contain secrets. The logger, native trace identity where available, and request-local memo are now implemented. Authentication and permissions remain Phase 6.

## Deadline policy

| Operation               | Budget |
| ----------------------- | -----: |
| Health                  |    5 s |
| Query / authentication  |   15 s |
| Mutation / external I/O |   30 s |
| Database                |   10 s |
| AI / files              |  120 s |

Only health and generic HTTP query/mutation budgets are selected today. The mounted system tRPC and future feature adapters must explicitly select operation budgets without trusting client input; child operations must respect the remaining enclosing budget. AI/streaming lifetimes require a separate design; no streaming routes are exposed now.

A deadline aborts the request-local signal. Pass it explicitly to cancellable I/O (e.g. fetch with signal) and check throwIfAborted before irreversible effects. The HTTP boundary awaits the handler instead of racing mutable Hono context against a timer, and rejects late success. Work that ignores the signal can exceed its budget or perform side effects. This is cooperative cancellation, not hard preemption or transaction rollback. Timers and disconnect listeners are disposed in finally, including error cases. Durable work must be handed to a future persistent job system; do not assume waitUntil is durable.

The existing compatibility date is retained and enable_request_signal opts into incoming disconnect signals. No bindings were added. Regenerate Worker declarations with pnpm cf:typegen and verify the flag in the actual runtime before merge. Cloudflare clocks/timers have runtime-specific behavior and the CPU limit is separate.

- [Workers Request.signal](https://developers.cloudflare.com/workers/runtime-apis/request/)
- [Compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/)
- [Worker web standards](https://developers.cloudflare.com/workers/runtime-apis/web-standards/)
- [Worker limits](https://developers.cloudflare.com/workers/platform/limits/)
- [ADR-007](../decisions/ADR-007-request-lifecycle.md)
