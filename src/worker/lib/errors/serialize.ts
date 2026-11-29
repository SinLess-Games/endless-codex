import { HTTPException } from "hono/http-exception";
import { httpErrorResponseSchema, type HttpErrorResponse } from "@/shared/schemas/errors";
import { AppError, InternalError } from "@/worker/lib/errors/app-error";
import { ERROR_CATALOG, type ErrorCode, type ErrorStatus } from "@/worker/lib/errors/catalog";

const httpCodes: Readonly<Partial<Record<number, ErrorCode>>> = {
  400: "BAD_REQUEST",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  405: "METHOD_NOT_SUPPORTED",
  409: "CONFLICT",
  413: "PAYLOAD_TOO_LARGE",
  422: "BUSINESS_RULE_VIOLATION",
  429: "RATE_LIMIT_EXCEEDED",
  500: "INTERNAL_SERVER_ERROR",
  502: "EXTERNAL_SERVICE_FAILURE",
  503: "SERVICE_UNAVAILABLE",
  504: "DEADLINE_EXCEEDED",
};

export function normalizeError(error: unknown): AppError {
  if (error instanceof AppError && Object.hasOwn(ERROR_CATALOG, error.code)) {
    return error;
  }
  if (error instanceof HTTPException) {
    const code = httpCodes[error.status];
    if (code) {
      return new AppError(code, error);
    }
  }
  // A raw ZodError can be an output/configuration failure, not a client mistake.
  // Input adapters must explicitly classify validation failures.
  return new InternalError(error);
}

export function serializeError(
  error: unknown,
  requestId: string,
  timestamp = new Date().toISOString(),
): { status: ErrorStatus; body: HttpErrorResponse } {
  const normalized = normalizeError(error);
  const { status, category, message, retryable } = ERROR_CATALOG[normalized.code];

  // Never copy error.message, stack, cause, arbitrary details or HTTPException responses.
  return {
    status,
    body: httpErrorResponseSchema.parse({
      error: { code: normalized.code, category, message, requestId, timestamp, retryable },
    }),
  };
}
