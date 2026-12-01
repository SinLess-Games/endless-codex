import { describe, expect, it, vi } from "vitest";
import { createGithubFeedback } from "@/worker/lib/support/github-feedback";
import { createDeadline } from "@/worker/lib/request/deadline";
import { defaultFeatureFlag, type FeatureFlagKey } from "@/shared/schemas/feature-flags";

const feature = {
  kind: "feature",
  title: "New journal filter",
  details: "Filter by quest",
  publicationConsent: true,
};
const bug = {
  kind: "bug",
  title: "Missing item",
  details: "Inventory issue",
  steps: "Open inventory",
  expected: "Item appears",
  actual: "Item absent",
  publicationConsent: true,
};
function fixture() {
  const deadline = createDeadline(3000);
  const transport = vi.fn<typeof fetch>(async () => Response.json({ number: 42 }, { status: 201 }));
  const readFlag = vi.fn(async (key: FeatureFlagKey) => ({
    ...defaultFeatureFlag(key),
    enabled: true,
  }));
  const admit = vi.fn(async () => true);
  return { deadline, transport, readFlag, admit, token: "fixture-only" };
}
describe("GitHub feedback adapter", () => {
  it("creates independently gated issue types at the fixed repository", async () => {
    const f = fixture();
    try {
      expect(await createGithubFeedback(feature, f)).toEqual({ kind: "created", number: 42 });
      expect(await createGithubFeedback(bug, f)).toEqual({ kind: "created", number: 42 });
      expect(f.readFlag.mock.calls).toEqual([["featureRequests"], ["bugReports"]]);
      const [url, init] = f.transport.mock.calls[1]!;
      expect(url).toBe("https://api.github.com/repos/SinLess-Games/endless-codex/issues");
      expect(init?.redirect).toBe("manual");
      expect(init?.cache).toBe("no-store");
      const body = JSON.parse(String(init?.body));
      expect(body.labels).toEqual(["bug"]);
      expect(body.body).toContain("Steps to reproduce");
      expect(body.body).toContain("    Item absent");
      expect(JSON.parse(String(f.transport.mock.calls[0]?.[1]?.body)).labels).toEqual([
        "enhancement",
      ]);
    } finally {
      f.deadline.dispose();
    }
  });
  it("rejects private tickets, missing consent, injected fields and incomplete bugs", async () => {
    const f = fixture();
    try {
      for (const input of [
        { ...feature, kind: "ticket" },
        { ...feature, publicationConsent: false },
        { ...feature, repository: "other/repo" },
        { ...bug, steps: "" },
        { ...feature, diagnostics: "private" },
      ])
        expect(await createGithubFeedback(input, f)).toEqual({ kind: "invalid" });
      expect(f.transport).not.toHaveBeenCalled();
    } finally {
      f.deadline.dispose();
    }
  });
  it("fails closed without flags, credentials or independent admission", async () => {
    const f = fixture();
    try {
      expect(await createGithubFeedback(feature, { ...f, token: undefined })).toEqual({
        kind: "unavailable",
      });
      f.readFlag.mockImplementationOnce(async (key) => defaultFeatureFlag(key));
      expect(await createGithubFeedback(feature, f)).toEqual({ kind: "unavailable" });
      f.admit.mockResolvedValueOnce(false);
      expect(await createGithubFeedback(bug, f)).toEqual({ kind: "rejected" });
      expect(f.transport).not.toHaveBeenCalled();
    } finally {
      f.deadline.dispose();
    }
  });
  it("does not retry or disclose uncertain upstream outcomes", async () => {
    const f = fixture();
    try {
      f.transport.mockRejectedValueOnce(new Error("secret upstream data"));
      expect(await createGithubFeedback(bug, f)).toEqual({ kind: "unknown" });
      expect(f.transport).toHaveBeenCalledTimes(1);
      f.transport.mockResolvedValueOnce(Response.json({ number: "bad" }, { status: 201 }));
      expect(await createGithubFeedback(bug, f)).toEqual({ kind: "unknown" });
    } finally {
      f.deadline.dispose();
    }
  });
});
