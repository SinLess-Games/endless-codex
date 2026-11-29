import type { RequestMemo } from "@/worker/lib/cache/request-memo";
import { API_VERSION, VERSIONED_API_ROOT } from "@/shared/constants/api";
import type { WorkerConfig } from "@/worker/config/environment";
import type { RequestLogger, TraceIdentity } from "@/worker/lib/observability/logger";
import type { RequestDeadline } from "@/worker/lib/request/deadline";

export interface RequestContext {
  readonly requestId: string;
  readonly request: Request;
  /** Real Workers bind Env; the Node Hono test harness can omit bindings. */
  readonly env: Readonly<Partial<Env>>;
  readonly executionCtx: ExecutionContext | undefined;
  readonly config: WorkerConfig;
  readonly startedAt: number;
  readonly apiVersion: typeof API_VERSION | null;
  readonly deadline: RequestDeadline;
  readonly signal: AbortSignal;
  readonly logger: RequestLogger;
  readonly memo: RequestMemo;
  readonly trace?: TraceIdentity;
}

export function resolveApiVersion(path: string): RequestContext["apiVersion"] {
  return path === VERSIONED_API_ROOT || path.startsWith(`${VERSIONED_API_ROOT}/`)
    ? API_VERSION
    : null;
}
