import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";

import { authEmailPreviewRoutes as routes } from "./auth-email-preview-routes";

export function AuthEmailPreview({ path }: { path: keyof typeof routes }) {
  const registration = path === "/account/register-preview";
  const verification = path === "/account/verify-email";
  const reset = path === "/account/reset-password";
  const resend = path === "/account/resend-verification";
  const recovery = path === "/account/recovery-preview";
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get("token"));
  const [pending, setPending] = useState(false);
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
    const form = event.currentTarget;
    const values = new FormData(form);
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
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setNotice(
          response.status === 400
            ? "Check the details you entered or request a fresh link."
            : "This action is unavailable. Check the local Worker or try again.",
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
      setNotice("Couldn’t reach the local Worker.");
    } finally {
      setPending(false);
    }
  }

  const validLink = token !== null && /^[a-f0-9]{64}$/.test(token);
  return (
    <section className="mx-auto grid w-full max-w-lg gap-4 p-6">
      <h1 className="font-heading text-2xl">{routes[path]}</h1>
      <p>This is a local development preview. Use a test account and an inbox you control.</p>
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
            <Button type="submit">{pending ? "Working…" : routes[path]}</Button>
          </fieldset>
        </form>
      )}
      <p role="status" aria-live="polite">
        {notice}
      </p>
      <nav className="flex flex-wrap gap-4 underline" aria-label="Local account options">
        <a href="/account/register-preview">Register</a>
        <a href="/account/resend-verification">Resend verification</a>
        <a href="/account/recovery-preview">Request a reset</a>
        <a href="/api/v1/auth/signin">OAuth sign-in</a>
      </nav>
    </section>
  );
}
