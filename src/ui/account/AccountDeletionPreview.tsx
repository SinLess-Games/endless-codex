import { AccountDeletionImpact } from "./AccountDeletionImpact";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";

const endpoint = "/api/v1/account/deletion-preview/";
const confirmPhrase = "DELETE MY ACCOUNT";
const responseShape = z.strictObject({
  sharedCampaigns: z.number().int().nonnegative(),
  staff: z.boolean(),
  confirmation: z.enum(["password", "recent-sign-in", "sign-in-again"]),
  csrfToken: z.string().regex(/^[a-f0-9]{64}$/),
});
const scheduled = z.strictObject({
  recoveryCode: z.string().regex(/^[a-f0-9]{64}$/),
  recoverUntil: z.iso.datetime(),
});
const recoverPath = "/account/recover-deletion-preview";

async function send(action: string, body: unknown, csrf?: string, signal?: AbortSignal) {
  return fetch(endpoint + action, {
    method: "POST",
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
    signal,
    headers: { "Content-Type": "application/json", ...(csrf ? { "X-CSRF-Token": csrf } : {}) },
    body: JSON.stringify(body),
  });
}

export function AccountDeletionPreview({ onScheduled }: { onScheduled: () => void }) {
  const [status, setStatus] = useState<z.infer<typeof responseShape>>();
  const [receipt, setReceipt] = useState<z.infer<typeof scheduled>>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const receiptHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (receipt) receiptHeading.current?.focus();
  }, [receipt]);
  useEffect(() => {
    const controller = new AbortController();
    void send("status", {}, undefined, controller.signal)
      .then(async (result) => {
        if (!result.ok) return;
        const next = responseShape.parse(await result.json());
        if (!controller.signal.aborted) setStatus(next);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      !status ||
      busy ||
      status.staff ||
      status.sharedCampaigns ||
      status.confirmation === "sign-in-again"
    )
      return;
    const form = event.currentTarget;
    const input = new FormData(form);
    const confirmation = String(input.get("confirmation") ?? "");
    const password = String(input.get("password") ?? "");
    if (confirmation !== confirmPhrase) {
      setNotice("Type the confirmation phrase exactly.");
      return;
    }
    form.reset();
    setNotice("");
    setBusy(true);
    try {
      const result = await send(
        "schedule",
        { confirmation, ...(status.confirmation === "password" ? { password } : {}) },
        status.csrfToken,
      );
      if (!result.ok) throw new Error(String(result.status));
      setReceipt(scheduled.parse(await result.json()));
      onScheduled();
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      setNotice(
        code === "409"
          ? "Transfer shared campaigns or remove staff access before trying again."
          : code === "401"
            ? "Confirm your password or sign in again."
            : "Couldn’t schedule account deletion.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (receipt)
    return (
      <section
        aria-label="Account deletion scheduled"
        className="mt-7 grid gap-3 rounded border p-4"
      >
        <h2 className="text-xl font-heading" ref={receiptHeading} tabIndex={-1}>
          Account deletion scheduled
        </h2>
        <p>You’ve been signed out on all devices.</p>
        <p>
          Cancel before{" "}
          <time dateTime={receipt.recoverUntil}>
            {new Date(receipt.recoverUntil).toLocaleString(undefined, { timeZoneName: "short" })}
          </time>
          .
        </p>
        <div className="grid gap-2 rounded border p-3">
          <h3 className="font-heading">Your one-time recovery code</h3>
          <p>Save this code and bookmark the cancellation page. The code won’t be shown again.</p>
          <code className="break-all select-all">{receipt.recoveryCode}</code>
        </div>
        <a href={recoverPath}>Cancel scheduled deletion</a>
      </section>
    );
  if (!status) return null;
  return (
    <section aria-label="Delete your account" className="mt-7 grid gap-3 rounded border p-4">
      <h2 className="text-xl font-heading">Delete your account</h2>
      <p>
        Scheduling deletion signs you out on all devices. You have 30 days to cancel using the
        recovery code shown after you confirm. Download your data first if you want a copy.
      </p>
      <AccountDeletionImpact />
      <p>Local preview: permanent deletion is off.</p>
      {status.sharedCampaigns > 0 && (
        <p role="status">
          Transfer ownership of your {status.sharedCampaigns} shared campaign
          {status.sharedCampaigns === 1 ? "" : "s"} before scheduling deletion.
        </p>
      )}
      {status.staff && (
        <p role="status">
          Staff access must be removed before this account can be scheduled for deletion.
        </p>
      )}
      {status.confirmation === "sign-in-again" && (
        <p>Sign in again, then return here within five minutes to continue.</p>
      )}
      {!status.staff && status.sharedCampaigns === 0 && status.confirmation !== "sign-in-again" && (
        <form className="grid gap-3 max-w-md" onSubmit={(event) => void submit(event)}>
          {status.confirmation === "password" && (
            <label>
              Confirm password for deletion
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className="block w-full rounded border p-2"
              />
            </label>
          )}
          <label>
            Type DELETE MY ACCOUNT
            <input
              name="confirmation"
              autoComplete="off"
              required
              className="block w-full rounded border p-2"
            />
          </label>
          <Button type="submit" disabled={busy} variant="destructive">
            Schedule account deletion
          </Button>
        </form>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

export function RecoverAccountDeletionPreview() {
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelled, setCancelled] = useState(false);
  const confirmation = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (cancelled) confirmation.current?.focus();
  }, [cancelled]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setNotice("");
    setBusy(true);
    try {
      const result = await send("cancel", {
        email: String(fields.get("email") ?? ""),
        code: String(fields.get("code") ?? "")
          .trim()
          .toLowerCase(),
      });
      if (result.status !== 204) throw new Error();
      form.reset();
      setCancelled(true);
    } catch {
      setNotice("Couldn’t cancel deletion. Check the address, recovery code and deadline.");
    } finally {
      setBusy(false);
    }
  }
  if (cancelled)
    return (
      <section className="site-detail-card grid gap-3">
        <h1 className="text-2xl font-heading" ref={confirmation} tabIndex={-1}>
          Scheduled deletion cancelled
        </h1>
        <p>Your old sessions stay signed out. Sign in again to use your account.</p>
        <a href="/">Back to sign-in</a>
      </section>
    );
  return (
    <section className="site-detail-card grid gap-3">
      <h1 className="text-2xl font-heading">Cancel scheduled deletion</h1>
      <p>
        Use the recovery code you saved when requesting deletion. It works once, before the 30-day
        deadline. Cancelling does not sign you in.
      </p>
      <form className="grid max-w-md gap-3" onSubmit={(event) => void submit(event)}>
        <label>
          Account email
          <input
            className="block w-full rounded border p-2"
            type="email"
            name="email"
            autoComplete="username"
            required
          />
        </label>
        <label>
          Deletion recovery code
          <input
            className="block w-full rounded border p-2"
            name="code"
            type="password"
            autoComplete="off"
            required
          />
        </label>
        <Button type="submit" disabled={busy}>
          Cancel account deletion
        </Button>
      </form>
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}
