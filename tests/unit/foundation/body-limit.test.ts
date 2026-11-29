import { TEST_WORKER_ENV } from "../../helpers/worker-env";
import { describe, expect, it } from "vitest";
import { createApp } from "@/worker/app";
import { MAX_API_BODY_BYTES } from "@/worker/middleware/body-limit";

const url = "https://endless-codex.com/api/v1/health";
const headers = { Origin: "https://endless-codex.com", "Content-Type": "application/json" };

describe("Phase 2.5 API body limits", () => {
  it("rejects oversized request bodies before reaching the route", async () => {
    const response = await createApp().request(
      url,
      {
        method: "POST",
        headers: { ...headers, "Content-Length": String(MAX_API_BODY_BYTES + 1) },
        body: "x".repeat(MAX_API_BODY_BYTES + 1),
      },
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(413);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("does not reject small bodies based on size", async () => {
    const response = await createApp().request(
      url,
      {
        method: "POST",
        headers,
        body: "{}",
      },
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(405);
  });

  it("does not affect GET health checks", async () => {
    const response = await createApp().request(url, undefined, TEST_WORKER_ENV);
    expect(response.status).toBe(200);
  });
  it.each(["POST", "PUT", "PATCH", "DELETE"])(
    "enforces actual size on %s regardless of Content-Length",
    async (method) => {
      const response = await createApp().request(
        url,
        {
          method,
          headers: { ...headers, "Content-Length": "1" },
          body: "x".repeat(MAX_API_BODY_BYTES + 1),
        },
        TEST_WORKER_ENV,
      );
      expect(response.status).toBe(413);
    },
  );

  it("accepts exactly the maximum body and rejects malformed lengths", async () => {
    const response = await createApp().request(
      url,
      { method: "POST", headers, body: "x".repeat(MAX_API_BODY_BYTES) },
      TEST_WORKER_ENV,
    );
    expect(response.status).toBe(405);
    for (const length of ["1junk", "-1", "1, 2", "1"]) {
      const result = await createApp().request(
        url,
        { method: "POST", headers: { ...headers, "Content-Length": length }, body: "{}" },
        TEST_WORKER_ENV,
      );
      expect(result.status).toBe(400);
    }
  });

  it("cancels a stalled request body at the application deadline", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull() {
        return new Promise(() => {});
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request(url, {
      method: "POST",
      headers,
      body,
      duplex: "half",
    } as RequestInit);
    const response = await createApp(() => 30).request(request, undefined, TEST_WORKER_ENV);
    expect(response.status).toBe(504);
    expect(cancelled).toBe(true);
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
