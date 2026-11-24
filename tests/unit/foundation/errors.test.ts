import { describe, expect, it } from "vitest";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { AppError, ValidationError } from "@/worker/lib/errors/app-error";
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
