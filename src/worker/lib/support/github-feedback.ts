import { z } from "zod";
import { githubFeedbackSchema } from "@/shared/schemas/feedback";
import {
  isFeatureEnabled,
  type FeatureFlagState,
  type FeatureFlagKey,
} from "@/shared/schemas/feature-flags";
import type { RequestDeadline } from "@/worker/lib/request/deadline";

const endpoint = "https://api.github.com/repos/SinLess-Games/endless-codex/issues";
const receiptSchema = z.object({ number: z.number().int().positive() });
type Receipt =
  | { kind: "created"; number: number }
  | { kind: "unavailable" | "invalid" | "rejected" | "unknown" };

// The admission adapter must independently authorize and rate-limit a real
// request (including replay/spam protection). A flag is never admission.
export type FeedbackAdmission = (signal: AbortSignal) => Promise<boolean>;
function literalText(value: string) {
  // Indented code prevents Markdown, HTML, mentions and issue references from
  // becoming executable formatting or notifications in untrusted issue text.
  return value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => "    " + line)
    .join("\n");
}

/** Not mounted on a public route until trusted admission is implemented. */
export async function createGithubFeedback(
  input: unknown,
  options: {
    token: string | undefined;
    readFlag: (key: FeatureFlagKey) => Promise<FeatureFlagState>;
    admit: FeedbackAdmission;
    deadline: RequestDeadline;
    transport?: typeof fetch;
  },
): Promise<Receipt> {
  const parsed = githubFeedbackSchema.safeParse(input);
  if (!parsed.success) return { kind: "invalid" };
  const feedback = parsed.data;
  if (!options.token?.trim()) return { kind: "unavailable" };
  try {
    options.deadline.throwIfAborted();
    const key = feedback.kind === "bug" ? "bugReports" : "featureRequests";
    const flag = await options.readFlag(key);
    if (flag.key !== key || !isFeatureEnabled(flag, true)) return { kind: "unavailable" };
    if (!(await options.admit(options.deadline.signal))) return { kind: "rejected" };
    options.deadline.throwIfAborted();
  } catch {
    return { kind: "unavailable" };
  }
  const body = [
    "Submitted through the Endless Codex website. User-provided text; not verified.",
    "### Description",
    literalText(feedback.details),
    ...(feedback.kind === "bug"
      ? [
          "### Steps to reproduce",
          literalText(feedback.steps),
          "### Expected behavior",
          literalText(feedback.expected),
          "### Actual behavior",
          literalText(feedback.actual),
        ]
      : []),
  ].join("\n\n");
  try {
    // Do not retry a non-idempotent create, follow redirects, or expose upstream
    // responses. A timeout may mean GitHub accepted the issue.
    const response = await (options.transport ?? fetch)(endpoint, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + options.token,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "Endless-Codex",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({
        title:
          (feedback.kind === "bug" ? "[Bug] " : "[Feature] ") +
          feedback.title.replaceAll("@", "＠"),
        body,
        labels: [feedback.kind === "bug" ? "bug" : "enhancement"],
      }),
      redirect: "manual",
      cache: "no-store",
      signal: options.deadline.signal,
    });
    if (response.status !== 201) {
      await response.body?.cancel().catch(() => undefined);
      return { kind: "unknown" };
    }
    const receipt = receiptSchema.safeParse(await response.json());
    return receipt.success ? { kind: "created", number: receipt.data.number } : { kind: "unknown" };
  } catch {
    return { kind: "unknown" };
  }
}
