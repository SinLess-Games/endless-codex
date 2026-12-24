import { describe, expect, it, vi } from "vitest";
import { verifyTurnstile } from "@/worker/lib/auth/turnstile";
const origin = "https://dev.endless-codex.com";
const secret = { TURNSTILE_SECRET: "synthetic-secret" };
const valid = { success: true, action: "signup", hostname: "dev.endless-codex.com" };
const data = { turnstileToken: "synthetic-token", email: "fixture@example.test" };
describe("Turnstile server verification", () => {
  it("preserves isolated loopback tests and fails closed for hosted missing input", async () => {
    const fetcher = vi.fn<typeof fetch>();
    expect(await verifyTurnstile({}, "http://127.0.0.1:8787", "signup", data, fetcher)).toEqual({
      ok: true,
      body: data,
    });
    for (const value of [
      null,
      [],
      {},
      { turnstileToken: 42 },
      { turnstileToken: "" },
      { turnstileToken: "x".repeat(2049) },
    ])
      expect((await verifyTurnstile(secret, origin, "signup", value, fetcher)).ok).toBe(false);
    expect((await verifyTurnstile({}, origin, "signup", data, fetcher)).ok).toBe(false);
    expect(
      (await verifyTurnstile(secret, "https://untrusted.example.test", "signup", data, fetcher)).ok,
    ).toBe(false);
    expect(
      (await verifyTurnstile({}, "https://endless-codex.com", "signup", data, fetcher)).ok,
    ).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("requires success and exact action/hostname; strips token before business handler", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(valid));
    expect(await verifyTurnstile(secret, origin, "signup", data, fetcher)).toEqual({
      ok: true,
      body: { email: data.email },
    });
    expect(fetcher.mock.calls[0][0]).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    expect(fetcher.mock.calls[0][1]?.redirect).toBe("manual");
    for (const payload of [
      { ...valid, success: false },
      { ...valid, action: "password-signin" },
      { ...valid, hostname: "localhost" },
      null,
    ])
      expect(
        (await verifyTurnstile(secret, origin, "signup", data, async () => Response.json(payload)))
          .ok,
      ).toBe(false);
    expect(
      (
        await verifyTurnstile(
          secret,
          origin,
          "signup",
          data,
          async () => new Response(null, { status: 302 }),
        )
      ).ok,
    ).toBe(false);
    expect(
      (await verifyTurnstile(secret, origin, "signup", data, async () => new Response("not-json")))
        .ok,
    ).toBe(false);
    expect(
      (
        await verifyTurnstile(secret, origin, "signup", data, async () => {
          throw Error("network");
        })
      ).ok,
    ).toBe(false);
  });
  it("requires server verification on the production origin too", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ...valid, hostname: "endless-codex.com" }));
    expect(
      (await verifyTurnstile(secret, "https://endless-codex.com", "signup", data, send)).ok,
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("accepts distinct approved action and rejects a replayed challenge", async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ...valid, action: "password-recovery" }))
      .mockResolvedValueOnce(
        Response.json({ success: false, "error-codes": ["timeout-or-duplicate"] }),
      );
    expect((await verifyTurnstile(secret, origin, "password-recovery", data, send)).ok).toBe(true);
    expect((await verifyTurnstile(secret, origin, "password-recovery", data, send)).ok).toBe(false);
  });
});
