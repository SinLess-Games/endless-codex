import { describe, expect, it, vi } from "vitest";
import { requestPasswordRecoveryPreview } from "@/worker/routes/auth-password-recovery-preview";
const mock = vi.hoisted(() => ({
  process: vi.fn(async () => undefined),
  deliver: vi.fn(),
  store: vi.fn(),
}));
vi.mock("@/worker/lib/auth/password-recovery", () => ({
  createPasswordRecoveryProcessor: () => mock.process,
}));
vi.mock("@/worker/lib/auth/action-email", () => ({ createAuthEmailDelivery: mock.deliver }));
vi.mock("@/worker/database/auth-admission", () => ({ createAuthAdmissionStore: mock.store }));
const origin = "http://localhost:5173";
const url = origin + "/api/v1/auth/request-password-reset";
const key = "A".repeat(43);
const env = (enabled = 1) =>
  ({
    AUTH_RECOVERY_PREVIEW_ENABLED: "true",
    AUTH_OAUTH_PREVIEW_ORIGIN: origin,
    AUTH_ADMISSION_KEY: key,
    AUTH_RESEND_API_KEY: "fake",
    AUTH_EMAIL_SENDER: "test@example.test",
    AUTH_EMAIL_PUBLIC_ORIGIN: origin,
    DB: { withSession: () => ({ prepare: () => ({ first: async () => enabled }) }) },
  }) as unknown as Env;
const req = (init: RequestInit = {}, path = url) =>
  new Request(path, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email: "test@example.test" }),
    ...init,
  });
const context = () => {
  const waits: Promise<unknown>[] = [];
  return { waits, waitUntil: (p: Promise<unknown>) => waits.push(p) };
};
describe("password recovery route admission", () => {
  it("fails closed outside the development preview and without valid origin or database", async () => {
    for (const target of ["production", "staging"] as const)
      expect((await requestPasswordRecoveryPreview(req(), env(), target, context())).status).toBe(
        404,
      );
    for (const overrides of [
      { AUTH_RECOVERY_PREVIEW_ENABLED: "false" },
      { AUTH_OAUTH_PREVIEW_ORIGIN: "https://example.test" },
      { DB: undefined },
    ])
      expect(
        (
          await requestPasswordRecoveryPreview(
            req(),
            { ...env(), ...overrides } as Env,
            "development",
            context(),
          )
        ).status,
      ).toBe(404);
    expect(
      (
        await requestPasswordRecoveryPreview(
          req({}, "http://127.0.0.1:5173/api/v1/auth/request-password-reset"),
          env(),
          "test",
          context(),
        )
      ).status,
    ).toBe(404);
  });
  it("rejects methods, untrusted origins, query strings, non-JSON bodies and disabled flags", async () => {
    expect(
      (await requestPasswordRecoveryPreview(new Request(url), env(), "test", context())).status,
    ).toBe(405);
    expect(
      (
        await requestPasswordRecoveryPreview(
          req({
            headers: { Origin: "https://evil.example.test", "Content-Type": "application/json" },
          }),
          env(),
          "test",
          context(),
        )
      ).status,
    ).toBe(403);
    expect(
      (await requestPasswordRecoveryPreview(req({}, url + "?x=1"), env(), "test", context()))
        .status,
    ).toBe(400);
    expect(
      (
        await requestPasswordRecoveryPreview(
          req({ headers: { Origin: origin } }),
          env(),
          "test",
          context(),
        )
      ).status,
    ).toBe(400);
    expect((await requestPasswordRecoveryPreview(req(), env(0), "test", context())).status).toBe(
      404,
    );
  });
  it("requires all private configuration and an execution context", async () => {
    expect((await requestPasswordRecoveryPreview(req(), env(), "test", undefined)).status).toBe(
      503,
    );
    for (const name of [
      "AUTH_ADMISSION_KEY",
      "AUTH_RESEND_API_KEY",
      "AUTH_EMAIL_SENDER",
      "AUTH_EMAIL_PUBLIC_ORIGIN",
    ] as const)
      expect(
        (
          await requestPasswordRecoveryPreview(
            req(),
            { ...env(), [name]: undefined } as Env,
            "test",
            context(),
          )
        ).status,
      ).toBe(503);
    expect(
      (
        await requestPasswordRecoveryPreview(
          req(),
          { ...env(), AUTH_ADMISSION_KEY: "short" } as Env,
          "test",
          context(),
        )
      ).status,
    ).toBe(503);
  });
  it("returns a uniform accepted response and defers processing even on malformed or rejected input", async () => {
    const c = context();
    const r = await requestPasswordRecoveryPreview(req(), env(), "test", c);
    expect(r.status).toBe(202);
    expect(await r.json()).toEqual({ status: "accepted" });
    await Promise.all(c.waits);
    expect(mock.process).toHaveBeenCalledWith({ email: "test@example.test" }, expect.any(Date));
    mock.process.mockRejectedValueOnce(new Error("private failure"));
    const bad = context();
    const rejected = await requestPasswordRecoveryPreview(
      req({ body: "not json" }),
      env(),
      "test",
      bad,
    );
    expect(rejected.status).toBe(202);
    await expect(Promise.all(bad.waits)).resolves.toBeDefined();
    expect(mock.process).toHaveBeenCalledWith(null, expect.any(Date));
  });
});
