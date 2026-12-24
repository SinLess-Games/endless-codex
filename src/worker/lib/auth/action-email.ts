import { readLoopbackAuthOrigin } from "./preview-origin";
import { emailCodePattern } from "./email-code";
import header from "./templates/assets/alpha-header.png?inline";
import frame from "./templates/assets/alpha-frame.png?inline";
import characterIcon from "./templates/assets/alpha-character.png?inline";
import worldIcon from "./templates/assets/alpha-world.png?inline";
import aiIcon from "./templates/assets/alpha-ai.png?inline";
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
type Config = {
  apiKey: string;
  senderAddress: string;
  appOrigin: string;
  localPreviewOrigin?: string;
};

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

function renderAccountMessage(
  label: string,
  reason: string,
  content: string,
  options: { expiry?: string; helpUrl?: string } = {},
) {
  const note = options.expiry
    ? '<p style="margin:12px 0 0;color:#dbc8e8;font:14px/21px Arial,sans-serif">' +
      escapeHtml(options.expiry + " " + ignore) +
      "</p>"
    : options.helpUrl
      ? '<p style="margin:12px 0 0;font:16px/22px Georgia,serif"><a style="color:#e0b1ff;text-decoration:underline" href="' +
        escapeHtml(options.helpUrl) +
        '">Visit the help center</a></p>'
      : "";
  const footerHelp = options.helpUrl
    ? ' Need help? <a style="color:#e0b1ff;text-decoration:underline" href="' +
      escapeHtml(options.helpUrl) +
      '">Help center</a>.'
    : "";
  const slots = {
    ACTION_LABEL: escapeHtml(label),
    ACTION_REASON: escapeHtml(reason),
    ACTION_CONTENT: content,
    ACTION_NOTE: note,
    FOOTER_HELP: footerHelp,
  };
  return accountActionTemplate.replace(
    /[{]{3}(ACTION_LABEL|ACTION_REASON|ACTION_CONTENT|ACTION_NOTE|FOOTER_HELP)[}]{3}/g,
    (_, slot: keyof typeof slots) => slots[slot],
  );
}

function actionButton(href: string, label: string) {
  return (
    '<table role="presentation" align="center" cellpadding="0" cellspacing="0" border="0"><tr>' +
    '<td align="center" bgcolor="#065674" style="background-color:#065674;background-image:linear-gradient(#099fbc,#063047 54%,#075c77);border:3px double #ffd491;border-radius:29px;box-shadow:0 0 10px #20dafa;mso-padding-alt:10px 25px">' +
    '<a href="' +
    escapeHtml(href) +
    '" style="display:inline-block;padding:10px 25px;color:#f5ffff;font:bold 19px/24px Georgia,serif;text-decoration:none">' +
    escapeHtml(label) +
    "</a></td></tr></table>"
  );
}

function inlinePng(contentId: string, filename: string, data: string) {
  const prefix = "data:image/png;base64,";
  if (!data.startsWith(prefix)) throw new Error("Invalid inline account email artwork");
  return {
    content_id: contentId,
    filename,
    content_type: "image/png",
    content: data.slice(prefix.length),
  };
}

export function accountEmailArtwork() {
  return [
    inlinePng("codex-header", "endless-codex-header.png", header),
    inlinePng("codex-frame", "endless-codex-frame.png", frame),
    inlinePng("codex-character-icon", "endless-codex-character-icon.png", characterIcon),
    inlinePng("codex-world-icon", "endless-codex-world-icon.png", worldIcon),
    inlinePng("codex-ai-icon", "endless-codex-ai-icon.png", aiIcon),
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
  return {
    subject,
    html: renderAccountMessage(subject, reason, actionButton(home, "Open Endless Codex"), {
      helpUrl: help,
    }),
    text: [subject, reason, home, help].join("\n\n"),
    attachments: accountEmailArtwork(),
  };
}

function createResendTransport(
  config: Config,
  post: typeof fetch = (input, init) => globalThis.fetch(input, init),
) {
  if (
    !(
      allowedOrigins.has(config.appOrigin) ||
      (config.appOrigin === config.localPreviewOrigin &&
        readLoopbackAuthOrigin(config.localPreviewOrigin) !== null)
    ) ||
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
      { expiry },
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
    const html = renderAccountMessage(subject, reason, display, { expiry });
    return send(to, subject, html, text, "email-sign-in-code/" + challengeHash);
  };
}

/** Security notification contains no password, key, recovery code or session identifier. */
export function createSecurityNoticeDelivery(config: Config, post?: typeof fetch) {
  const send = createResendTransport(config, post);
  return async (kind: string, to: string, eventId: string) => {
    const subjects: Record<string, string> = {
      "password-reset": "Your Endless Codex password was changed",
      "browser-signin": "New Endless Codex browser sign-in",
      "native-signin": "New Endless Codex device sign-in",
      "provider-linked": "A sign-in provider was connected",
      "provider-unlinked": "A sign-in provider was disconnected",
      "mfa-enrolled": "An authenticator was enabled",
      "passkey-enrolled": "A passkey was added",
      "passkey-revoked": "A passkey was removed",
      "recovery-codes-changed": "Your recovery codes were replaced",
    };
    if (!Object.hasOwn(subjects, kind) || !eventId || eventId.length > 4096)
      throw Error("Invalid security notification");
    const subject = subjects[kind];
    const reason =
      "An account security change occurred. If this was not you, review your account and change your password.";
    const account = new URL("/account", config.appOrigin).href;
    return send(
      to,
      subject,
      renderAccountMessage(subject, reason, actionButton(account, "Review your account")),
      [subject, reason, account].join("\n\n"),
      "security/" +
        Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(eventId))),
          (b) => b.toString(16).padStart(2, "0"),
        ).join(""),
    );
  };
}
