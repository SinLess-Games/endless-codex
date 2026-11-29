import { describe, expect, it, vi } from "vitest";
import { createApp } from "@/worker/app";
import { API_PATHS } from "@/shared/constants/api";
import { MAX_OTLP_BODY_BYTES, type OtlpAdmission } from "@/worker/routes/otlp";

const token = "test-collector-token-0123456789abcdef";
const env = { APP_ENV: "test", OTLP_INGEST_TOKEN: token } as never;
const headers = {
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/x-protobuf",
};
const payload = new Uint8Array([10, 0]);

describe("OTLP receiver boundary", () => {
  it("fails closed without a production admission implementation", async () => {
    const response = await createApp().request(
      API_PATHS.otlpMetrics,
      { method: "POST", headers, body: payload },
      env,
    );
    expect(response.status).toBe(503);
  });

  it("dispatches the three signals to an injected admission port", async () => {
    const admission = vi.fn<OtlpAdmission>().mockResolvedValue("accepted");
    const app = createApp(undefined, () => {}, admission);
    for (const [path, signal] of [
      [API_PATHS.otlpMetrics, "metrics"],
      [API_PATHS.otlpLogs, "logs"],
      [API_PATHS.otlpTraces, "traces"],
    ] as const) {
      const response = await app.request(path, { method: "POST", headers, body: payload }, env);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toBe("application/x-protobuf");
      expect((await response.arrayBuffer()).byteLength).toBe(0);
      expect(admission).toHaveBeenLastCalledWith(signal, payload, expect.anything());
    }
  });

  it("rejects invalid credentials and ambient browser requests", async () => {
    const admission = vi.fn<OtlpAdmission>();
    const app = createApp(undefined, () => {}, admission);
    for (const extra of [
      { Authorization: "Bearer invalid" },
      { Cookie: "session=test" },
      { Origin: "https://endless-codex.com" },
    ]) {
      const response = await app.request(
        API_PATHS.otlpMetrics,
        { method: "POST", headers: { ...headers, ...extra }, body: payload },
        env,
      );
      expect(response.status).toBe(401);
    }
    expect(admission).not.toHaveBeenCalled();
  });

  it("rejects unsupported encoding and oversized bodies before admission", async () => {
    const admission = vi.fn<OtlpAdmission>();
    const app = createApp(undefined, () => {}, admission);
    const compressed = await app.request(
      API_PATHS.otlpMetrics,
      { method: "POST", headers: { ...headers, "Content-Encoding": "gzip" }, body: payload },
      env,
    );
    expect(compressed.status).toBe(415);
    const oversized = await app.request(
      API_PATHS.otlpMetrics,
      { method: "POST", headers, body: new Uint8Array(MAX_OTLP_BODY_BYTES + 1) },
      env,
    );
    expect(oversized.status).toBe(413);
    expect(admission).not.toHaveBeenCalled();
  });

  it("does not acknowledge validation or queue failures", async () => {
    const admission = vi.fn<OtlpAdmission>().mockResolvedValueOnce("invalid");
    admission.mockRejectedValueOnce(new Error("private upstream error"));
    const app = createApp(undefined, () => {}, admission);
    const request = () =>
      app.request(API_PATHS.otlpMetrics, { method: "POST", headers, body: payload }, env);
    expect((await request()).status).toBe(400);
    const unavailable = await request();
    expect(unavailable.status).toBe(503);
    expect(await unavailable.text()).not.toContain("private");
  });

  it("does not exempt other unsafe API routes from the origin guard", async () => {
    const app = createApp(undefined, () => {});
    const response = await app.request(
      "/api/v1/unrelated",
      { method: "POST", headers, body: payload },
      env,
    );
    expect(response.status).toBe(403);
  });
});
