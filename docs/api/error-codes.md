# HTTP error codes

Phase 2.3 centralizes transport-independent application error codes and conventional HTTP serialization. Native tRPC error envelopes will be added separately in 2.6.

| Code                       | Category         | HTTP status | Transient hint |
| -------------------------- | ---------------- | ----------: | -------------- |
| `BAD_REQUEST`              | VALIDATION       |         400 | No             |
| `UNAUTHENTICATED`          | AUTHENTICATION   |         401 | No             |
| `FORBIDDEN`                | AUTHORIZATION    |         403 | No             |
| `NOT_FOUND`                | RESOURCE         |         404 | No             |
| `METHOD_NOT_SUPPORTED`     | VALIDATION       |         405 | No             |
| `CONFLICT`                 | CONFLICT         |         409 | No             |
| `PAYLOAD_TOO_LARGE`        | VALIDATION       |         413 | No             |
| `BUSINESS_RULE_VIOLATION`  | BUSINESS_LOGIC   |         422 | No             |
| `RATE_LIMIT_EXCEEDED`      | RATE_LIMIT       |         429 | Yes            |
| `CLIENT_CANCELLED`         | INFRASTRUCTURE   |         499 | No             |
| `INTERNAL_SERVER_ERROR`    | INTERNAL         |         500 | No             |
| `EXTERNAL_SERVICE_FAILURE` | EXTERNAL_SERVICE |         502 | No             |
| `SERVICE_UNAVAILABLE`      | INFRASTRUCTURE   |         503 | Yes            |
| `DEADLINE_EXCEEDED`        | INFRASTRUCTURE   |         504 | No             |

All public messages come from the reviewed catalog. Raw exception messages, stack traces, causes, arbitrary details and framework exception responses are never serialized. Unknown errors and raw Zod failures map to 500; explicitly classify client input failures as validation errors. Feature-specific codes/details require an explicit reviewed mapping, not arbitrary request data.

The retryable field is a transient-failure hint, never permission to replay a mutation. No automatic retry is implemented. Replay only safe queries or mutations protected by persistent idempotency, using bounded exponential backoff and jitter when that client infrastructure exists. A 504 does not prove that a mutation failed or rolled back. HTTP 499 is a nonstandard cancellation classification for a still-observable response or telemetry; a disconnected client may not receive it. No Retry-After is invented; the rate-limit middleware will provide it when appropriate.

See [ADR-005](../decisions/ADR-005-error-handling.md).
