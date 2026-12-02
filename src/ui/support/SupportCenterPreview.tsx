import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DesignSurface } from "@/ui/design/DesignSurface";
import { githubFeedbackSchema } from "@/shared/schemas/feedback";
import type { FeatureFlagState } from "@/shared/schemas/feature-flags";
import { HelpSearch } from "./HelpSearch";
import {
  availableRequestKinds,
  requestKinds,
  previewEnabled,
  reviewSupportDraft,
  exampleDiagnostics,
  type RequestKind,
} from "./support-model";

function SupportDraft({ flags }: { flags: readonly FeatureFlagState[] }) {
  const kinds = availableRequestKinds(flags);
  const [selection, setSelection] = useState<RequestKind>("ticket");
  const kind = kinds.includes(selection) ? selection : kinds[0];
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [diagnostics, setDiagnostics] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [steps, setSteps] = useState("");
  const [expected, setExpected] = useState("");
  const [actual, setActual] = useState("");
  const [publicationConsent, setPublicationConsent] = useState(false);
  const feedback =
    kind === "ticket"
      ? null
      : githubFeedbackSchema.safeParse({
          kind,
          title,
          details,
          publicationConsent,
          ...(kind === "bug" ? { steps, expected, actual } : {}),
        });
  const validFeedback = kind === "ticket" || feedback?.success === true;
  const diagnosticEnabled = previewEnabled(flags, "supportDiagnostics");
  const draft = reviewSupportDraft(
    { kind, title, details, diagnostics: kind === "ticket" && diagnosticEnabled && diagnostics },
    flags,
  );
  if (!kind) return <p role="status">Support request drafts are disabled in this preview.</p>;
  return (
    <section className="grid gap-3 rounded border bg-card p-4" aria-label="Support request preview">
      <h2 className="font-heading text-xl">Support request preview</h2>
      <p>
        Use fictional examples only. Drafts stay in this component's memory; no requests, GitHub
        issues, or account changes are submitted. Do not enter secrets or private data.
      </p>
      <label className="grid gap-1">
        Request type
        <select
          className="min-h-11 rounded border bg-background p-2"
          value={kind}
          onChange={(e) => {
            setSelection(e.target.value as RequestKind);
            // Private ticket text must never carry into a GitHub draft.
            setTitle("");
            setDetails("");
            setSteps("");
            setExpected("");
            setActual("");
            setDiagnostics(false);
            setReviewed(false);
            setPublicationConsent(false);
          }}
        >
          {kinds.map((k) => (
            <option key={k} value={k}>
              {requestKinds[k].label}
            </option>
          ))}
        </select>
      </label>
      <label className="grid gap-1">
        Example subject
        <Input
          maxLength={100}
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setReviewed(false);
          }}
        />
      </label>
      <label className="grid gap-1">
        Example description
        <textarea
          className="min-h-24 rounded border bg-background p-2"
          maxLength={1500}
          value={details}
          onChange={(e) => {
            setDetails(e.target.value);
            setReviewed(false);
          }}
        />
      </label>
      {kind === "bug" &&
        (
          [
            ["Steps to reproduce", steps, setSteps],
            ["Expected behavior", expected, setExpected],
            ["Actual behavior", actual, setActual],
          ] as const
        ).map(([label, value, update]) => (
          <label key={label} className="grid gap-1">
            {label}
            <textarea
              className="min-h-20 rounded border bg-background p-2"
              maxLength={1500}
              value={value}
              onChange={(e) => {
                update(e.target.value);
                setReviewed(false);
              }}
            />
          </label>
        ))}
      {kind !== "ticket" && (
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={publicationConsent}
            onChange={(e) => {
              setPublicationConsent(e.target.checked);
              setReviewed(false);
            }}
          />
          I understand this feedback would be sent to the project GitHub issue tracker. Do not
          include private or identifying information.
        </label>
      )}
      {kind === "ticket" && diagnosticEnabled && (
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={diagnostics}
            onChange={(e) => {
              setDiagnostics(e.target.checked);
              setReviewed(false);
            }}
          />
          Include example diagnostics (optional)
        </label>
      )}
      {kind === "ticket" && diagnosticEnabled && diagnostics && (
        <dl className="grid gap-1 rounded border p-2">
          {Object.entries(exampleDiagnostics).map(([key, value]) => (
            <div key={key}>
              <dt className="font-medium">{key}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p>
        {kind === "ticket"
          ? "Private support must remain private."
          : "Public feedback would require separate review and consent before publishing to GitHub."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!draft || !validFeedback} onClick={() => setReviewed(true)}>
          Review local draft
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            setSteps("");
            setExpected("");
            setActual("");
            setPublicationConsent(false);
            setTitle("");
            setDetails("");
            setDiagnostics(false);
            setReviewed(false);
          }}
        >
          Discard draft
        </Button>
      </div>
      {reviewed && draft && validFeedback && (
        <div className="grid gap-1 rounded border p-3">
          <p role="status">Local draft ready for review. Nothing sent.</p>
          <strong className="break-words">{draft.title}</strong>
          <p className="whitespace-pre-wrap break-words">{draft.details}</p>
          {kind === "bug" && (
            <dl>
              <dt>Steps to reproduce</dt>
              <dd className="whitespace-pre-wrap break-words">{steps}</dd>
              <dt>Expected behavior</dt>
              <dd className="whitespace-pre-wrap break-words">{expected}</dd>
              <dt>Actual behavior</dt>
              <dd className="whitespace-pre-wrap break-words">{actual}</dd>
            </dl>
          )}
          <Button disabled>
            {kind === "ticket"
              ? "Submit request (unavailable)"
              : "Create GitHub issue (unavailable)"}
          </Button>
        </div>
      )}
    </section>
  );
}
export function SupportCenterPreview({ flags = [] }: { flags?: readonly FeatureFlagState[] }) {
  const [client] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={client}>
      <DesignSurface surface="refined" className="min-h-screen p-4 sm:p-8">
        <main className="mx-auto grid max-w-4xl gap-4">
          <h1 className="font-heading text-3xl">Support center preview</h1>
          <HelpSearch />
          <SupportDraft flags={flags} />
          {previewEnabled(flags, "aiSupport") && (
            <section className="grid gap-2 rounded border bg-card p-4">
              <h2 className="font-heading text-xl">AI support assistant</h2>
              <p>
                Documentation-grounded assistance is planned. No AI request, account access or
                gameplay credit charge occurs.
              </p>
              <Button disabled>Ask support assistant (unavailable)</Button>
            </section>
          )}
          {previewEnabled(flags, "humanEscalation") && (
            <section className="grid gap-2 rounded border bg-card p-4">
              <h2 className="font-heading text-xl">Human escalation</h2>
              <p>A private support service must be connected before contacting an agent.</p>
              <Button disabled>Contact support agent (unavailable)</Button>
            </section>
          )}
        </main>
      </DesignSurface>
    </QueryClientProvider>
  );
}
