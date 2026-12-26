import { describe, expect, it, vi } from "vitest";
import {
  accountEmailArtwork,
  createAuthEmailCodeDelivery,
  createAuthEmailDelivery,
  createSecurityNoticeDelivery,
  renderAuthWelcomeEmail,
} from "@/worker/lib/auth/action-email";

const config = {
  apiKey: "synthetic-key",
  senderAddress: "accounts@endless-codex.com",
  appOrigin: "https://endless-codex.com",
};

describe("Auth email delivery", () => {
  it("sends branded HTML and text with a stable idempotency key and a fragment token", async () => {
    const post = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({ id: "synthetic-message-id" }));
    const send = createAuthEmailDelivery(config, post);
    const token = "a".repeat(64);
    await expect(send("verify_email", "player@example.test", token)).resolves.toEqual({
      providerId: "synthetic-message-id",
    });
    await send("verify_email", "player@example.test", token);
    const [url, init] = post.mock.calls[0];
    expect(url).toBe("https://api.resend.com/emails");
    expect(init?.redirect).toBe("manual");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer synthetic-key");
    expect(headers.get("idempotency-key")).toEqual(
      new Headers(post.mock.calls[1][1]?.headers).get("idempotency-key"),
    );
    expect(headers.get("idempotency-key")).not.toContain(token);
    const body = JSON.parse(String(init?.body));
    expect(body.to).toEqual(["player@example.test"]);
    expect(body.from).toBe("Endless Codex <accounts@endless-codex.com>");
    expect(body.text).toContain("https://endless-codex.com/account/verify-email#token=" + token);
    expect(body.html).toContain('lang="en"');
    expect(body.html).toContain(
      'href="https://endless-codex.com/account/verify-email#token=' + token,
    );
    expect(body.html).not.toContain("{{{");
    expect(body.html).toContain('alt="Endless Codex"');
    expect(body.attachments).toEqual(accountEmailArtwork());
    for (const image of body.attachments) {
      expect(body.html).toContain("cid:" + image.content_id);
      expect(image.content_type).toBe("image/png");
      expect(image.content).toMatch(/^iVBORw0KGgo/);
      const png = Buffer.from(image.content, "base64");
      expect(png[25]).toBe(6); // PNG RGBA color type, including alpha.
      expect(image.content.length).toBeLessThan(750_000);
      expect(image).not.toHaveProperty("path");
    }
  });

  it("only renders loopback email links for an explicitly matching local preview", async () => {
    const appOrigin = "http://localhost:8787";
    const localConfig = { ...config, appOrigin };
    const post = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ id: "synthetic-local" }));
    expect(() => createAuthEmailDelivery(localConfig, post)).toThrow();
    expect(() =>
      createAuthEmailDelivery(
        {
          ...localConfig,
          localPreviewOrigin: "http://localhost:5173",
        },
        post,
      ),
    ).toThrow();
    const unrelated = "https://unrelated.example.test";
    expect(() =>
      createAuthEmailDelivery(
        {
          ...localConfig,
          appOrigin: unrelated,
          localPreviewOrigin: unrelated,
        },
        post,
      ),
    ).toThrow();
    const token = "d".repeat(64);
    await createAuthEmailDelivery({ ...localConfig, localPreviewOrigin: appOrigin }, post)(
      "reset_password",
      "player@example.test",
      token,
    );
    const body = JSON.parse(String(post.mock.calls[0]?.[1]?.body));
    expect(body.text).toContain(appOrigin + "/account/reset-password#token=" + token);
  });

  it("renders the welcome layout without sending, tokens, or external image URLs", () => {
    const welcome = renderAuthWelcomeEmail(config.appOrigin);
    expect(welcome.subject).toBe("Your Codex Awaits");
    expect(welcome.html).toContain("Open Endless Codex");
    expect(welcome.html).toContain('href="https://endless-codex.com/help"');
    expect(welcome.html).not.toMatch(/src="https?:|#token=|\{\{\{/);
    expect(welcome.attachments.map((art) => art.content_id)).toEqual([
      "codex-header",
      "codex-frame",
      "codex-character-icon",
      "codex-world-icon",
      "codex-ai-icon",
    ]);
    expect(welcome.attachments.reduce((size, art) => size + art.content.length, 0)).toBeLessThan(
      650_000,
    );
    for (const art of welcome.attachments) expect(welcome.html).toContain("cid:" + art.content_id);
    expect(welcome.html).toMatch(/<h1[^>]*>\s*Your Codex Awaits\s*<\/h1>/);
    expect(welcome.html).toMatch(
      /<a href="https:\/\/endless-codex\.com\/"[^>]*>Open Endless Codex<\/a>/,
    );
    expect(welcome.html).not.toMatch(/frame-top|frame-bottom|codex-valley/);
    expect(welcome.html).toContain('background="cid:codex-frame"');
    expect(welcome.html).toContain("Create<br");
    expect(welcome.html).toContain("Run campaigns<br");
    expect(welcome.text).toContain("Your account is ready");
    expect(() => renderAuthWelcomeEmail("https://outside.example.test")).toThrow();
  });

  it("rejects an upstream redirect without forwarding the API key", async () => {
    const post = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 307,
        headers: { Location: "https://untrusted.example.test/emails" },
      }),
    );
    const send = createAuthEmailDelivery(config, post);
    await expect(send("verify_email", "player@example.test", "b".repeat(64))).rejects.toThrow(
      "Auth email delivery was not accepted (HTTP 307)",
    );
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][1]?.redirect).toBe("manual");
  });

  it("puts a leading-zero sign-in code in the email body, not the subject or a link", async () => {
    const post = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ id: "synthetic-code-mail" }));
    const send = createAuthEmailCodeDelivery(config, post);
    const challenge = "b".repeat(64);
    await expect(send("player@example.test", "042100", challenge)).resolves.toEqual({
      providerId: "synthetic-code-mail",
    });
    expect(post).toHaveBeenCalledTimes(1);
    const [, init] = post.mock.calls[0];
    const body = JSON.parse(String(init?.body));
    expect(body.subject).not.toContain("042100");
    expect(body.text).toContain("042100");
    expect(body.html).toContain("042100");
    expect(body.html).not.toContain("href=");
    expect(body.text).toContain("10 minutes");
    expect(new Headers(init?.headers).get("Idempotency-Key")).toBe(
      "endless-codex/auth/email-sign-in-code/" + challenge,
    );
    await expect(send("player@example.test", " 42100", challenge)).rejects.toThrow();
  });

  it("uses a stable opaque idempotency key and branded security notices without secrets", async () => {
    const post = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({ id: "synthetic-notice" }));
    const send = createSecurityNoticeDelivery(config, post);
    await send("password-reset", "player@example.test", "password-reset:private-user:2");
    await send("password-reset", "player@example.test", "password-reset:private-user:2");
    const [, init] = post.mock.calls[0];
    const body = JSON.parse(String(init?.body));
    expect(body.subject).toContain("password was changed");
    expect(body.text).toContain("review your account");
    expect(body.html).toContain("Review your account");
    expect(body.text).not.toContain("private-user");
    expect(body.html).not.toContain("private-user");
    expect(new Headers(init?.headers).get("Idempotency-Key")).toMatch(
      /^endless-codex\/auth\/security\/[a-f0-9]{64}$/,
    );
    expect(new Headers(init?.headers).get("Idempotency-Key")).toEqual(
      new Headers(post.mock.calls[1][1]?.headers).get("Idempotency-Key"),
    );
    await expect(send("unknown", "player@example.test", "event")).rejects.toThrow();
    await expect(send("password-reset", "player@example.test", "")).rejects.toThrow();
    await expect(send("password-reset", "player@example.test", "x".repeat(4097))).rejects.toThrow();
    await expect(send("password-reset", "invalid", "event")).rejects.toThrow();
    expect(post).toHaveBeenCalledTimes(2);
  });
  it("rejects untrusted links and invalid addresses, and does not disclose provider error bodies", async () => {
    const post = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        Response.json({ message: "private provider error" }, { status: 403 }),
      );
    expect(() =>
      createAuthEmailDelivery({ ...config, appOrigin: "https://outside.example.test" }, post),
    ).toThrow("Invalid auth email delivery configuration");
    const send = createAuthEmailDelivery(config, post);
    await expect(
      send("reset_password", "one@example.test,two@example.test", "a".repeat(64)),
    ).rejects.toThrow("Invalid auth email request");
    expect(post).not.toHaveBeenCalled();
    await expect(send("reset_password", "player@example.test", "a".repeat(64))).rejects.toThrow(
      "Auth email delivery was not accepted (HTTP 403)",
    );
    post.mockImplementationOnce(async () => Response.json({}));
    await expect(send("magic_sign_in", "player@example.test", "b".repeat(64))).rejects.toThrow(
      "Auth email acceptance could not be confirmed",
    );
  });
});
