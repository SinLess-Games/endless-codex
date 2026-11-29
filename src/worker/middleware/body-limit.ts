import type { MiddlewareHandler } from "hono";
import { isApiPath } from "@/worker/middleware/request-context";
import type { WorkerAppEnv } from "@/worker/types";

export const MAX_API_BODY_BYTES = 1024 * 1024;

/** Bound actual bytes, including streamed bodies, before dispatching a route. */
export const apiBodyLimit: MiddlewareHandler<WorkerAppEnv> = async (c, next) => {
  const request = c.req.raw;
  if (!isApiPath(c.req.path) || !request.body) return next();
  const length = request.headers.get("Content-Length");
  if (length !== null && !/^\d+$/.test(length))
    return c.json({ error: "Invalid request body length" }, 400);
  if (length !== null && Number(length) > MAX_API_BODY_BYTES)
    return c.json({ error: "Request body too large" }, 413);

  const deadline = c.get("deadline");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  deadline.signal.addEventListener("abort", cancel, { once: true });
  try {
    for (;;) {
      deadline.throwIfAborted();
      const { done, value } = await reader.read();
      deadline.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_API_BODY_BYTES) {
        cancel();
        return c.json({ error: "Request body too large" }, 413);
      }
      chunks.push(value);
    }
  } finally {
    deadline.signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
  if (length !== null && Number(length) !== size)
    return c.json({ error: "Invalid request body length" }, 400);
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  // Preserve request metadata and signal while providing a fresh bounded body.
  c.req.raw = new Request(request, { body });
  return next();
};
