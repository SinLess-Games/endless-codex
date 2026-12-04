import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";

const base = "/api/v1/account/data-export/";
const token = z.object({
  csrfToken: z.string().regex(/^[0-9a-f]{64}$/),
  confirmation: z.enum(["password", "recent-sign-in", "sign-in-again"]),
});
const exportState = z.discriminatedUnion("state", [
  z.object({ state: z.literal("idle") }),
  z.object({ state: z.literal("pending") }),
  z.object({ state: z.literal("ready"), expiresAt: z.iso.datetime() }),
  z.object({ state: z.literal("failed"), reason: z.enum(["too-large", "retry"]) }),
]);

export function AccountExportPreview() {
  const [authorization, setAuthorization] = useState<z.infer<typeof token>>();
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<z.infer<typeof exportState>>({ state: "idle" });
  const expiresAt = job.state === "ready" ? job.expiresAt : undefined;
  const csrfToken = authorization?.csrfToken;
  useEffect(() => {
    if (!csrfToken) return;
    const proof = csrfToken;
    const controller = new AbortController();
    let timer: number | undefined;
    async function check() {
      try {
        const result = await fetch(base + "status", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal: controller.signal,
          headers: { "Content-Type": "application/json", "X-CSRF-Token": proof },
          body: "{}",
        });
        if (!result.ok) {
          if (result.status === 401 || result.status === 403) {
            if (!controller.signal.aborted) setNotice("Sign in again to check your export.");
            return;
          }
          throw new Error("Export status unavailable.");
        }
        const current = exportState.parse(await result.json());
        if (controller.signal.aborted) return;
        setJob(current);
        if (current.state === "pending") timer = window.setTimeout(() => void check(), 2500);
      } catch {
        if (!controller.signal.aborted) timer = window.setTimeout(() => void check(), 8000);
      }
    }
    void check();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [csrfToken, job.state]);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(base + "csrf", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: "{}",
    })
      .then(async (result) => {
        if (!result.ok) return;
        const data = token.parse(await result.json());
        if (!controller.signal.aborted) setAuthorization(data);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!authorization || authorization.confirmation === "sign-in-again" || busy) return;
    const form = event.currentTarget;
    const mode = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    if (mode !== "request" && mode !== "download") return;
    if (job.state === "pending" || (mode === "request" && job.state === "ready")) return;
    setNotice("");
    const password = String(new FormData(form).get("password") ?? "");
    form.reset();
    setBusy(true);
    try {
      const result = await fetch(base + mode, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: { "Content-Type": "application/json", "X-CSRF-Token": authorization.csrfToken },
        body: JSON.stringify(authorization.confirmation === "password" ? { password } : {}),
      });
      if (!result.ok) throw new Error(String(result.status));
      if (mode === "request") {
        setJob(exportState.parse(await result.json()));
        return;
      }
      const blob = await result.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "endless-codex-data.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice("Your export was downloaded.");
    } catch (error) {
      const reason = error instanceof Error ? error.message : "";
      if (reason === "404") setJob({ state: "idle" });
      setNotice(
        reason === "404"
          ? "No active export. Request a new copy first."
          : reason === "401"
            ? "Confirm your current password, or sign in again."
            : reason === "429"
              ? "Too many requests. Wait a little before trying again."
              : "Couldn’t complete the export. Try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!authorization) return null;
  return (
    <section className="mt-7 grid gap-3 rounded border p-4" aria-label="Export your data">
      <h2 className="text-xl font-heading">Export your data</h2>
      <p>
        Request a private JSON copy of your profile, settings, uploaded picture and your own
        campaign and character records. Sign-in secrets and other players’ private information are
        not included. You can leave this page while we prepare your copy. Once ready, your download
        is available for 24 hours.
      </p>
      <form className="grid gap-3 max-w-md" onSubmit={(event) => void submit(event)}>
        {authorization.confirmation === "password" && (
          <label>
            Confirm password for export
            <input
              type="password"
              autoComplete="current-password"
              name="password"
              required
              className="block w-full rounded border p-2"
            />
          </label>
        )}
        {authorization.confirmation === "sign-in-again" && (
          <p>
            Sign in again, then return here within five minutes to request or download your copy.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button
            type="submit"
            value="request"
            disabled={
              busy ||
              job.state === "pending" ||
              job.state === "ready" ||
              authorization.confirmation === "sign-in-again"
            }
          >
            Request data export
          </Button>
          <Button
            type="submit"
            value="download"
            disabled={
              busy || job.state === "pending" || authorization.confirmation === "sign-in-again"
            }
            variant="outline"
          >
            Download data export
          </Button>
        </div>
      </form>
      <p role="status">
        {notice ||
          (job.state === "pending" && "Preparing your export. You can come back later.") ||
          (job.state === "failed" &&
            (job.reason === "too-large"
              ? "This export exceeded the current processing limit. No partial download was saved."
              : "We couldn’t prepare your export. Request a new copy to try again.")) ||
          (expiresAt && (
            <>
              Your export is ready until{" "}
              <time dateTime={expiresAt}>
                {new Date(expiresAt).toLocaleString(undefined, { timeZoneName: "short" })}
              </time>
              .
            </>
          ))}
      </p>
    </section>
  );
}
