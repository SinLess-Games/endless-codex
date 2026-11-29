import { describe, expect, it } from "vitest";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import {
  AppError,
  ValidationError,
  AuthenticationError,
  AuthorizationError,
  ResourceNotFoundError,
  MethodNotSupportedError,
  ConflictError,
  PayloadTooLargeError,
  BusinessLogicError,
  RateLimitError,
  ClientCancelledError,
  InternalError,
  ExternalServiceError,
  InfrastructureError,
  DeadlineExceededError,
} from "@/worker/lib/errors/app-error";
import { ERROR_CATALOG, type ErrorCode } from "@/worker/lib/errors/catalog";
import { serializeError } from "@/worker/lib/errors/serialize";

const id = "b5a47d9a-47d3-4e39-a213-836ad28f1042";
const timestamp = "2026-11-24T12:00:00.000Z";

describe("public error catalog", () => {
  it.each(Object.keys(ERROR_CATALOG) as ErrorCode[])("maps %s safely", (code) => {
    const error = new AppError(code, new Error("private-cause"));
    error.message = "private-message";
    const result = serializeError(error, id, timestamp);
    expect(result.status).toBe(ERROR_CATALOG[code].status);
    expect(result.body.error).toEqual({
      code,
      category: ERROR_CATALOG[code].category,
      message: ERROR_CATALOG[code].message,
      requestId: id,
      timestamp,
      retryable: ERROR_CATALOG[code].retryable,
    });
    expect(JSON.stringify(result.body)).not.toContain("private");
  });

  it.each([
    [ValidationError, "BAD_REQUEST"],
    [AuthenticationError, "UNAUTHENTICATED"],
    [AuthorizationError, "FORBIDDEN"],
    [ResourceNotFoundError, "NOT_FOUND"],
    [MethodNotSupportedError, "METHOD_NOT_SUPPORTED"],
    [ConflictError, "CONFLICT"],
    [PayloadTooLargeError, "PAYLOAD_TOO_LARGE"],
    [BusinessLogicError, "BUSINESS_RULE_VIOLATION"],
    [RateLimitError, "RATE_LIMIT_EXCEEDED"],
    [ClientCancelledError, "CLIENT_CANCELLED"],
    [InternalError, "INTERNAL_SERVER_ERROR"],
    [ExternalServiceError, "EXTERNAL_SERVICE_FAILURE"],
    [InfrastructureError, "SERVICE_UNAVAILABLE"],
    [DeadlineExceededError, "DEADLINE_EXCEEDED"],
  ] as const)("preserves typed error contract for %s", (ErrorType, code) => {
    const cause = new Error("private-fixture");
    const error = new ErrorType(cause);
    expect(error).toBeInstanceOf(AppError);
    expect(error.code).toBe(code);
    expect(error.cause).toBe(cause);
    expect(serializeError(error, id, timestamp)).toEqual(
      serializeError(new AppError(code), id, timestamp),
    );
  });

  it("does not expose unmapped HTTP exception statuses", () => {
    expect(serializeError(new HTTPException(418, { message: "private" }), id).body.error.code).toBe(
      "INTERNAL_SERVER_ERROR",
    );
  });

  it("does not expose an HTTPException response or message", () => {
    const result = serializeError(
      new HTTPException(403, { res: new Response("private"), message: "private" }),
      id,
    );
    expect(result.status).toBe(403);
    expect(result.body.error.code).toBe("FORBIDDEN");
    expect(JSON.stringify(result.body)).not.toContain("private");
  });

  it("maps arbitrary thrown values and raw output validation errors to 500", () => {
    const invalid = z.string().safeParse(123);
    for (const error of ["private", { token: "private" }, new Error("private"), invalid.error]) {
      expect(serializeError(error, id).status).toBe(500);
      expect(JSON.stringify(serializeError(error, id).body)).not.toContain("private");
    }
  });

  it("requires an explicit input validation classification", () => {
    expect(serializeError(new ValidationError("private"), id).status).toBe(400);
  });
});
