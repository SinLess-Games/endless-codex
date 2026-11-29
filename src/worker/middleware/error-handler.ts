import type { Context } from "hono";
import { normalizeError, serializeError } from "@/worker/lib/errors/serialize";
import type { WorkerAppEnv } from "@/worker/types";

export function renderHttpError(c: Context<WorkerAppEnv>, error: unknown): Response {
  const requestId = c.get("requestId") ?? crypto.randomUUID();
  const signal = c.get("deadline")?.signal;
  const normalized = normalizeError(signal?.aborted ? signal.reason : error);
  c.set("errorCode", normalized.code);
  const { status, body } = serializeError(normalized, requestId);

  // Construct a fresh response, rather than inheriting a failed handler's headers/body.
  // Keep the known method Allow header only; future security middleware must wrap this.
  const headers = new Headers({
    "Content-Type": "application/json; charset=UTF-8",
    "Cache-Control": "no-store",
    "X-Request-Id": requestId,
  });
  if (status === 405 && c.get("allowReadMethods")) {
    headers.set("Allow", "GET, HEAD");
  }
  const response = new Response(JSON.stringify(body), { status, headers });
  // Hono merges old response headers in its setter unless the prior response is cleared.
  c.res = undefined;
  c.res = response;
  return response;
}
