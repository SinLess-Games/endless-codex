import type { ErrorCategory } from "@/shared/schemas/errors";

interface ErrorDefinition {
  readonly category: ErrorCategory;
  readonly status:
    400 | 401 | 403 | 404 | 405 | 409 | 413 | 422 | 429 | 499 | 500 | 502 | 503 | 504;
  readonly message: string;
  readonly retryable: boolean;
}

// Only reviewed catalog messages are eligible for public serialization.
export const ERROR_CATALOG = {
  BAD_REQUEST: {
    category: "VALIDATION",
    status: 400,
    message: "The request is invalid.",
    retryable: false,
  },
  UNAUTHENTICATED: {
    category: "AUTHENTICATION",
    status: 401,
    message: "Authentication is required.",
    retryable: false,
  },
  FORBIDDEN: {
    category: "AUTHORIZATION",
    status: 403,
    message: "Access is denied.",
    retryable: false,
  },
  NOT_FOUND: {
    category: "RESOURCE",
    status: 404,
    message: "The requested API route was not found.",
    retryable: false,
  },
  METHOD_NOT_SUPPORTED: {
    category: "VALIDATION",
    status: 405,
    message: "The requested HTTP method is not supported.",
    retryable: false,
  },
  CONFLICT: {
    category: "CONFLICT",
    status: 409,
    message: "The request conflicts with current resource state.",
    retryable: false,
  },
  PAYLOAD_TOO_LARGE: {
    category: "VALIDATION",
    status: 413,
    message: "The request payload is too large.",
    retryable: false,
  },
  BUSINESS_RULE_VIOLATION: {
    category: "BUSINESS_LOGIC",
    status: 422,
    message: "The operation violates an application rule.",
    retryable: false,
  },
  RATE_LIMIT_EXCEEDED: {
    category: "RATE_LIMIT",
    status: 429,
    message: "Too many requests.",
    retryable: true,
  },
  CLIENT_CANCELLED: {
    category: "INFRASTRUCTURE",
    status: 499,
    message: "The request was cancelled.",
    retryable: false,
  },
  INTERNAL_SERVER_ERROR: {
    category: "INTERNAL",
    status: 500,
    message: "An unexpected server error occurred.",
    retryable: false,
  },
  EXTERNAL_SERVICE_FAILURE: {
    category: "EXTERNAL_SERVICE",
    status: 502,
    message: "An external service failed.",
    retryable: false,
  },
  SERVICE_UNAVAILABLE: {
    category: "INFRASTRUCTURE",
    status: 503,
    message: "The service is temporarily unavailable.",
    retryable: true,
  },
  DEADLINE_EXCEEDED: {
    category: "INFRASTRUCTURE",
    status: 504,
    message: "The operation exceeded its deadline.",
    retryable: false,
  },
} as const satisfies Record<string, ErrorDefinition>;

export type ErrorCode = keyof typeof ERROR_CATALOG;
export type ErrorStatus = (typeof ERROR_CATALOG)[ErrorCode]["status"];
