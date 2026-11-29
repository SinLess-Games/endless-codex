import { ERROR_CATALOG, type ErrorCode } from "@/worker/lib/errors/catalog";

export class AppError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, cause?: unknown) {
    super(ERROR_CATALOG[code].message, { cause });
    this.name = new.target.name;
    this.code = code;
  }
}

export class ValidationError extends AppError {
  constructor(cause?: unknown) {
    super("BAD_REQUEST", cause);
  }
}

export class AuthenticationError extends AppError {
  constructor(cause?: unknown) {
    super("UNAUTHENTICATED", cause);
  }
}

export class AuthorizationError extends AppError {
  constructor(cause?: unknown) {
    super("FORBIDDEN", cause);
  }
}

export class ResourceNotFoundError extends AppError {
  constructor(cause?: unknown) {
    super("NOT_FOUND", cause);
  }
}

export class MethodNotSupportedError extends AppError {
  constructor(cause?: unknown) {
    super("METHOD_NOT_SUPPORTED", cause);
  }
}

export class ConflictError extends AppError {
  constructor(cause?: unknown) {
    super("CONFLICT", cause);
  }
}

export class PayloadTooLargeError extends AppError {
  constructor(cause?: unknown) {
    super("PAYLOAD_TOO_LARGE", cause);
  }
}

export class BusinessLogicError extends AppError {
  constructor(cause?: unknown) {
    super("BUSINESS_RULE_VIOLATION", cause);
  }
}

export class RateLimitError extends AppError {
  constructor(cause?: unknown) {
    super("RATE_LIMIT_EXCEEDED", cause);
  }
}

export class ClientCancelledError extends AppError {
  constructor(cause?: unknown) {
    super("CLIENT_CANCELLED", cause);
  }
}

export class InternalError extends AppError {
  constructor(cause?: unknown) {
    super("INTERNAL_SERVER_ERROR", cause);
  }
}

export class ExternalServiceError extends AppError {
  constructor(cause?: unknown) {
    super("EXTERNAL_SERVICE_FAILURE", cause);
  }
}

export class InfrastructureError extends AppError {
  constructor(cause?: unknown) {
    super("SERVICE_UNAVAILABLE", cause);
  }
}

export class DeadlineExceededError extends AppError {
  constructor(cause?: unknown) {
    super("DEADLINE_EXCEEDED", cause);
  }
}
