import { emailCodePattern } from "./email-code";
import hero from "./templates/assets/codex-hero.jpg?inline";
import landscape from "./templates/assets/codex-landscape.jpg?inline";
import accountActionTemplate from "./templates/account-action.html?raw";
import { authTokenPattern, hashOpaqueAuthToken } from "./opaque-token";

const templates = {
  verify_email: {
    action: "Verify your email",
    path: "/account/verify-email",
    reason: "Confirm this address for your Endless Codex account.",
  },
  reset_password: {
    action: "Reset your password",
    path: "/account/reset-password",
    reason: "Use the link below to choose a new Endless Codex password.",
  },
  magic_sign_in: {
    action: "Sign in to Endless Codex",
    path: "/account/magic-sign-in",
    reason: "Use this one-time link to sign in to your Endless Codex account.",
  },
} as const;
type Purpose = keyof typeof templates;
type Config = { apiKey: string; senderAddress: string; appOrigin: string };

const allowedOrigins = new Set(["https://endless-codex.com", "https://dev.endless-codex.com"]);
const senderPattern = /^[a-z0-9][a-z0-9._+-]{0,63}@(mail\.)?endless-codex\.com$/;
const recipientPattern = /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/u;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderAccountMessage(label: string, reason: string, content: string, expiry?: string) {
  const copy = { ACTION_LABEL: label, ACTION_REASON: reason };
  const note = expiry
    ? '<p style="margin:18px 0 0;color:#dbc8e8;font:14px/21px Arial,sans-serif">' +
      escapeHtml(expiry + " " + ignore) +
      "</p>"
    : "";
  return accountActionTemplate.replace(
    /\{\{\{(ACTION_LABEL|ACTION_REASON|ACTION_NOTE|ACTION_CONTENT)\}\}\}/g,
    (_, slot: keyof typeof copy | "ACTION_CONTENT" | "ACTION_NOTE") =>
      slot === "ACTION_CONTENT" ? content : slot === "ACTION_NOTE" ? note : escapeHtml(copy[slot]),
  );
}

function actionButton(href: string, label: string) {
  return (
    '<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0"><tr>' +
    '<td align="center" bgcolor="#06455e" style="background-color:#06455e;background-image:linear-gradient(#0c6b83,#063146);border:2px solid #ffcf89;border-radius:28px;mso-padding-alt:13px 22px">' +
    '<a href="' +
    escapeHtml(href) +
    '" style="display:inline-block;padding:13px 22px;color:#f5ffff;font:bold 18px/22px Georgia,serif;text-decoration:none">' +
    escapeHtml(label) +
    "</a></td></tr></table>"
  );
}

function inlineJpeg(contentId: string, filename: string, data: string) {
  const prefix = "data:image/jpeg;base64,";
  if (!data.startsWith(prefix)) throw new Error("Invalid inline account email artwork");
  return {
    content_id: contentId,
    filename,
    content_type: "image/jpeg",
    content: data.slice(prefix.length),
  };
}

export function accountEmailArtwork() {
  return [
    inlineJpeg("endless-codex-hero", "endless-codex-hero.jpg", hero),
    inlineJpeg("endless-codex-landscape", "endless-codex-landscape.jpg", landscape),
  ];
}

// A welcome layout, not a delivery trigger. Do not email on account creation
// until the account is actually eligible to sign in and the send is wired.
export function renderAuthWelcomeEmail(appOrigin: string) {
  if (!allowedOrigins.has(appOrigin)) throw new Error("Invalid welcome email origin");
  const subject = "Your Codex Awaits";
  const reason =
    "Welcome to Endless Codex. Your account is ready, and your next adventure begins here.";
  const home = new URL("/", appOrigin).href;
  const help = new URL("/help", appOrigin).href;
  const content =
    actionButton(home, "Open Endless Codex") +
    '<p style="margin:16px 0 4px;font:16px/22px Georgia,serif"><a style="color:#e0b1ff" href="' +
    escapeHtml(help) +
    '">Visit the help center</a></p>';
  return {
    subject,
    html: renderAccountMessage(subject, reason, content),
    text: [subject, reason, home, help].join("\n\n"),
  };
}

function createResendTransport(
  config: Config,
  post: typeof fetch = (input, init) => globalThis.fetch(input, init),
) {
  if (
    !allowedOrigins.has(config.appOrigin) ||
    !senderPattern.test(config.senderAddress) ||
    !config.apiKey.trim()
  )
    throw new Error("Invalid auth email delivery configuration");

  return async function send(
    to: string,
    subject: string,
    html: string,
    text: string,
    idempotencyKey: string,
  ) {
    if (to.length > 254 || !recipientPattern.test(to))
      throw new Error("Invalid auth email request");
    const response = await post("https://api.resend.com/emails", {
      method: "POST",
      // Workers supports manual, not error. A 3xx fails the status check below.
      redirect: "manual",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: "Bearer " + config.apiKey,
        "Content-Type": "application/json",
        "Idempotency-Key": "endless-codex/auth/" + idempotencyKey,
      },
      body: JSON.stringify({
        from: "Endless Codex <" + config.senderAddress + ">",
        to: [to],
        subject,
        html,
        text,
        attachments: accountEmailArtwork(),
      }),
    });
    if (!response.ok)
      throw new Error("Auth email delivery was not accepted (HTTP " + response.status + ")");
    const body = (await response.json()) as { id?: unknown } | null;
    if (typeof body?.id !== "string" || !body.id)
      throw new Error("Auth email acceptance could not be confirmed");
    return { providerId: body.id };
  };
}
const ignore = "If you didn’t request this, you can ignore this email.";

export function createAuthEmailDelivery(config: Config, post?: typeof fetch) {
  const send = createResendTransport(config, post);
  return async function sendAuthActionEmail(purpose: Purpose, to: string, token: string) {
    if (!Object.hasOwn(templates, purpose) || !authTokenPattern.test(token))
      throw new Error("Invalid auth email request");
    const template = templates[purpose];
    const link = new URL(template.path, config.appOrigin);
    // Link scanners and access logs do not see tokens from URL fragments.
    link.hash = new URLSearchParams({ token }).toString();
    const href = link.toString();
    const expiry = "This link expires after 15 minutes and can only be used once.";
    const text = ["Endless Codex", template.reason, href, expiry, ignore].join("\n\n");
    const html = renderAccountMessage(
      template.action,
      template.reason,
      actionButton(href, template.action),
      expiry,
    );
    return send(
      to,
      template.action,
      html,
      text,
      purpose + "/" + (await hashOpaqueAuthToken(token)),
    );
  };
}

export function createAuthEmailCodeDelivery(config: Config, post?: typeof fetch) {
  const send = createResendTransport(config, post);
  return async function sendSignInCode(to: string, code: string, challengeHash: string) {
    if (!emailCodePattern.test(code) || !authTokenPattern.test(challengeHash))
      throw new Error("Invalid auth email request");
    const subject = "Your Endless Codex sign-in code";
    const reason = "Enter this code in the same browser where you requested it.";
    const expiry = "This code expires after 10 minutes and can only be used once.";
    const display =
      '<p style="display:inline-block;margin:0;padding:10px 20px;background-color:#12273e;border:1px solid #a884d1;border-radius:10px;font:bold 28px/32px monospace;color:#a5f3fc;letter-spacing:3px;text-align:center">' +
      escapeHtml(code) +
      "</p>";
    const text = ["Endless Codex", reason, code, expiry, ignore].join("\n\n");
    const html = renderAccountMessage(subject, reason, display, expiry);
    return send(to, subject, html, text, "email-sign-in-code/" + challengeHash);
  };
}
