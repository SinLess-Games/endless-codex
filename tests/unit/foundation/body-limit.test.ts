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
});
