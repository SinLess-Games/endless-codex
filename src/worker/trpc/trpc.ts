import { initTRPC } from "@trpc/server";
import type { RequestContext } from "@/worker/lib/request/context";

// Only stable, client-safe messages are exposed by tRPC. In particular,
// unexpected exceptions must not disclose their original message or stack.
const safeMessages = {
  BAD_REQUEST: "Invalid request",
  UNAUTHORIZED: "Authentication required",
  FORBIDDEN: "Permission denied",
  NOT_FOUND: "Procedure not found",
  METHOD_NOT_SUPPORTED: "Method not supported",
  TIMEOUT: "Request timed out",
  CONFLICT: "Conflict",
  PRECONDITION_FAILED: "Precondition failed",
  PAYLOAD_TOO_LARGE: "Request payload too large",
  TOO_MANY_REQUESTS: "Too many requests",
  CLIENT_CLOSED_REQUEST: "Request cancelled",
  INTERNAL_SERVER_ERROR: "Internal server error",
  PARSE_ERROR: "Invalid request",
  NOT_IMPLEMENTED: "Not implemented",
  BAD_GATEWAY: "Upstream service error",
  SERVICE_UNAVAILABLE: "Service unavailable",
  GATEWAY_TIMEOUT: "Upstream request timed out",
  UNSUPPORTED_MEDIA_TYPE: "Unsupported media type",
  UNPROCESSABLE_CONTENT: "Invalid request content",
} as const;

const t = initTRPC.context<RequestContext>().create({
  errorFormatter({ shape, error, ctx }) {
    // Never spread error.cause or shape.data: both may include sensitive
    // implementation details or validation payloads.
    const code = error.code;
    const message = (safeMessages as Readonly<Record<string, string>>)[code] ?? "Request failed";
    return {
      message,
      code: shape.code,
      data: {
        code,
        httpStatus: shape.data.httpStatus,
        requestId: ctx?.requestId,
      },
    };
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;
export const createCallerFactory = t.createCallerFactory;
