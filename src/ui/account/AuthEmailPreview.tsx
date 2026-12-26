import { TurnstileChallenge } from "./TurnstileChallenge";
import { hostedTurnstile } from "./turnstile-host";
import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { CelestialDivider, CelestialFrame } from "@/components/ui/celestial-ornament";
import { ArrowRight, CheckCircle2, MailCheck, ShieldCheck, KeyRound, Mail } from "lucide-react";
import emblem from "@/ui/assets/brand/book-emblem.webp";
import landscape from "@/ui/assets/brand/celestial-realm-1280.webp";
import "./auth-email-preview.css";

import { authEmailPreviewRoutes as routes } from "./auth-email-preview-routes";

export function AuthEmailPreview({ path }: { path: keyof typeof routes }) {
  const registration = path === "/account/register-preview";
  const verification = path === "/account/verify-email";
  const hosted = window.location.origin === "https://dev.endless-codex.com";
  const reset = path === "/account/reset-password";
  const resend = path === "/account/resend-verification";
  const recovery = path === "/account/recovery-preview";
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token"));
  const [pending, setPending] = useState(false);
  const [botToken, setBotToken] = useState<string | null>(null);
  const [botAttempt, setBotAttempt] = useState(0);
  const protect = hostedTurnstile() && (registration || recovery);
  const [done, setDone] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if ((verification || reset) && window.location.hash) {
      history.replaceState(history.state, "", path);
    }
  }, [path, reset, verification]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || done) return;
    if (protect && !botToken) {
      setNotice("Please complete bot verification first.");
      return;
    }
    const form = event.currentTarget;
    const values = new FormData(form);
    if (reset && values.get("password") !== values.get("confirm-password")) {
      setNotice("The passwords do not match. Please enter them again.");
      return;
    }
    const route = registration
      ? "register"
      : verification
        ? "verify-email"
        : reset
          ? "reset-password"
          : resend
            ? "resend-verification"
            : "request-password-reset";
    const body = registration
      ? {
          email: values.get("email"),
          displayName: values.get("name"),
          password: values.get("password"),
          termsVersion: "local-preview-2026-12-03",
          privacyVersion: "local-preview-2026-12-03",
          acceptsTerms: values.has("terms"),
          acceptsPrivacy: values.has("privacy"),
          ageAttested: values.has("age"),
        }
      : verification
        ? { token }
        : reset
          ? { token, password: values.get("password") }
          : resend
            ? { email: values.get("email"), password: values.get("password") }
            : { email: values.get("email") };
    setPending(true);
    setNotice("");
    try {
      const response = await fetch("/api/v1/auth/" + route, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        body: JSON.stringify(protect ? { ...body, turnstileToken: botToken } : body),
      });
      if (!response.ok) {
        setNotice(
          response.status === 403 && protect
            ? "Bot verification failed. Please try again."
            : response.status === 400
              ? verification
                ? "This verification link is invalid or expired. Request a fresh one below."
                : reset
                  ? "This reset link is invalid or expired, or the password does not meet the requirements. Request a fresh link if needed."
                  : "Check the details you entered or request a fresh link."
              : "This action is unavailable. Please try again.",
        );
        return;
      }
      form.reset();
      setDone(true);
      setNotice(
        verification
          ? "Email verified."
          : reset
            ? "Password reset."
            : "If the address is eligible, check your inbox. Open the link on this same computer.",
      );
    } catch {
      setNotice("Couldn’t reach Endless Codex. Please try again.");
    } finally {
      if (protect) {
        setBotToken(null);
        setBotAttempt((v) => v + 1);
      }
      setPending(false);
    }
  }

  const validLink = token !== null && /^[a-f0-9]{64}$/.test(token);
  if (verification || reset || recovery) {
    return (
      <section className="auth-verification" aria-labelledby="auth-verification-title">
        <img className="auth-verification-art" src={landscape} alt="" />
        <div className="auth-verification-content">
          <a
            href="/"
            className="site-brand auth-verification-brand"
            aria-label="Endless Codex home"
          >
            <img src={emblem} alt="" width="256" height="167" />
            <span className="site-wordmark">
              <span>Endless</span>
              <span>Codex</span>
            </span>
          </a>
          <CelestialFrame className="auth-verification-card">
            <div className="auth-verification-seal" aria-hidden="true">
              {done ? (
                <CheckCircle2 />
              ) : verification ? (
                <MailCheck />
              ) : reset ? (
                <KeyRound />
              ) : (
                <Mail />
              )}
            </div>
            <p className="site-eyebrow">
              {verification ? "Your journey begins" : "Secure your journey"}
            </p>
            <h1 id="auth-verification-title">
              {verification
                ? done
                  ? "Your email is verified"
                  : "Verify your email"
                : reset
                  ? done
                    ? "Your password is reset"
                    : "Reset your password"
                  : done
                    ? "Check your inbox"
                    : "Request a password reset"}
            </h1>
            <CelestialDivider className="w-full" />
            <p className="auth-verification-lead">
              {verification
                ? done
                  ? "Your identity is confirmed. The next chapter of your adventure awaits."
                  : "One final step before the Codex opens to you. Confirm your email to secure your account."
                : reset
                  ? done
                    ? "Your password has been changed and previous sessions have been signed out. Return to your account to continue."
                    : "Choose a new password to restore access to your Endless Codex account."
                  : done
                    ? "If your address is eligible, we’ve sent a secure reset link. Open it on this computer."
                    : "Enter your account email. We’ll send you a private, single-use link to choose a new password."}
            </p>
            {done ? (
              <Button asChild variant="celestial" size="lg">
                <a href={reset ? "/account" : "/"}>
                  {reset ? "Return to sign in" : "Continue to Endless Codex"}{" "}
                  <ArrowRight aria-hidden="true" />
                </a>
              </Button>
            ) : recovery || validLink ? (
              <form
                className="auth-recovery-form grid gap-3 w-full"
                onSubmit={(event) => void submit(event)}
              >
                {recovery && (
                  <label>
                    Email address
                    <input
                      name="email"
                      type="email"
                      required
                      maxLength={254}
                      autoComplete="email"
                    />
                  </label>
                )}
                {reset && (
                  <>
                    <label>
                      New password
                      <input
                        name="password"
                        type="password"
                        required
                        minLength={15}
                        maxLength={1024}
                        autoComplete="new-password"
                        aria-describedby="reset-password-help"
                      />
                    </label>
                    <p id="reset-password-help">
                      Use at least 15 characters. A long, unique passphrase is best.
                    </p>
                    <label>
                      Confirm new password
                      <input
                        name="confirm-password"
                        type="password"
                        required
                        minLength={15}
                        maxLength={1024}
                        autoComplete="new-password"
                      />
                    </label>
                  </>
                )}
                {recovery && protect && (
                  <TurnstileChallenge
                    action="password-recovery"
                    onToken={setBotToken}
                    attempt={botAttempt}
                  />
                )}
                <Button
                  type="submit"
                  variant="celestial"
                  size="lg"
                  disabled={pending || (protect && !botToken)}
                >
                  {pending
                    ? verification
                      ? "Verifying…"
                      : "Working…"
                    : verification
                      ? "Verify your email"
                      : reset
                        ? "Reset your password"
                        : "Send reset link"}
                </Button>
              </form>
            ) : (
              <p className="auth-verification-notice" role="status">
                {verification
                  ? "Open the complete verification link from your email, or request a new one."
                  : "Open the complete password reset link from your email, or request a new one."}
              </p>
            )}
            <p className="auth-verification-notice" role="status" aria-live="polite">
              {notice}
            </p>
            {!done && !recovery && (
              <a
                className="auth-verification-link"
                href={verification ? "/account/resend-verification" : "/account/recovery-preview"}
              >
                {verification ? "Request a new verification email" : "Request a new reset link"}
              </a>
            )}
            <div className="auth-verification-security">
              <ShieldCheck aria-hidden="true" />{" "}
              <span>
                {verification
                  ? "Private, single-use verification"
                  : "Private reset link · expires in 15 minutes"}
              </span>
            </div>
          </CelestialFrame>
          <footer className="auth-verification-footer">
            Endless Codex · SinLess Games{hosted ? " · Development" : " · Local preview"}
          </footer>
        </div>
      </section>
    );
  }
  return (
    <section className="mx-auto grid w-full max-w-lg gap-4 p-6">
      <h1 className="font-heading text-2xl">{routes[path]}</h1>
      <p>This is a development preview. Use a test account and an inbox you control.</p>
      {(verification || reset) && !validLink ? (
        <p role="status">Open the complete link from your email on this computer.</p>
      ) : (
        <form className="grid gap-3" onSubmit={(event) => void submit(event)}>
          <fieldset className="grid gap-3" disabled={pending || done}>
            {(registration || recovery || resend) && (
              <label>
                Email{" "}
                <input
                  className="block w-full rounded border p-2"
                  name="email"
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                />
              </label>
            )}
            {registration && (
              <label>
                Display name{" "}
                <input
                  className="block w-full rounded border p-2"
                  name="name"
                  required
                  maxLength={80}
                  autoComplete="nickname"
                />
              </label>
            )}
            {(registration || reset || resend) && (
              <label>
                {resend ? "Password" : "New password"}{" "}
                <input
                  className="block w-full rounded border p-2"
                  name="password"
                  type="password"
                  required
                  minLength={15}
                  maxLength={1024}
                  autoComplete={resend ? "current-password" : "new-password"}
                />
              </label>
            )}
            {registration && (
              <>
                <label>
                  <input name="terms" type="checkbox" required /> I accept the{" "}
                  <a className="underline" href="/terms-of-use" target="_blank" rel="noreferrer">
                    draft terms for this test
                  </a>
                  .
                </label>
                <label>
                  <input name="privacy" type="checkbox" required /> I acknowledge the{" "}
                  <a className="underline" href="/privacy-policy" target="_blank" rel="noreferrer">
                    draft privacy policy for this test
                  </a>
                  .
                </label>
                <label>
                  <input name="age" type="checkbox" required /> I am at least 16 years old.
                </label>
              </>
            )}
            {registration && protect && (
              <TurnstileChallenge action="signup" onToken={setBotToken} attempt={botAttempt} />
            )}
            <Button type="submit" disabled={protect && !botToken}>
              {pending ? "Working…" : routes[path]}
            </Button>
          </fieldset>
        </form>
      )}
      <p role="status" aria-live="polite">
        {notice}
      </p>
      <nav className="flex flex-wrap gap-4 underline" aria-label="Development account options">
        <a href="/account/register-preview">Register</a>
        <a href="/account/resend-verification">Resend verification</a>
        <a href="/account/recovery-preview">Request a reset</a>
        <a href="/api/v1/auth/signin">OAuth sign-in</a>
      </nav>
    </section>
  );
}
