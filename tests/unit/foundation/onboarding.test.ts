import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ResourceState } from "@/ui/dashboard/Dashboard";
import { describe, it, expect } from "vitest";
import {
  defaultGuide,
  guideSteps,
  guideSchema,
  transitionGuide,
  loadGuide,
  saveGuide,
  guideStorageKey,
} from "@/ui/dashboard/onboarding-model";

describe("onboarding preferences", () => {
  it("starts an optional seven-step guide and finishes only on the last step", () => {
    let guide = defaultGuide();
    expect(guide.status).toBe("new");
    expect(transitionGuide(guide, "next")).toEqual(guide);
    guide = transitionGuide(guide, "start");
    expect(transitionGuide(guide, "back").step).toBe(0);
    for (let i = 0; i < guideSteps.length - 1; i++) {
      guide = transitionGuide(guide, "next");
      expect(guide.status).toBe("inProgress");
      expect(guide.step).toBe(i + 1);
    }
    guide = transitionGuide(guide, "next");
    expect(guide.status).toBe("completed");
    expect(guideSchema.safeParse(guide).success).toBe(true);
    expect(transitionGuide(guide, "start")).toMatchObject({ status: "inProgress", step: 0 });
  });
  it("skips and resumes progress, resets without changing the hint preference", () => {
    let guide = transitionGuide(defaultGuide(), "start");
    guide = transitionGuide(transitionGuide(guide, "next"), "next");
    guide = transitionGuide(guide, "skip");
    expect(guide).toMatchObject({ status: "skipped", step: 2 });
    guide = transitionGuide(guide, "toggleHints");
    expect(transitionGuide(guide, "start")).toMatchObject({
      status: "inProgress",
      step: 2,
      hints: false,
    });
    expect(transitionGuide(guide, "restart")).toMatchObject({
      status: "inProgress",
      step: 0,
      hints: false,
    });
  });
  it("rejects malformed, unknown and out-of-range state", () => {
    for (const value of [
      { ...defaultGuide(), version: 2 },
      { ...defaultGuide(), step: 9 },
      { ...defaultGuide(), status: "completed" },
      { ...defaultGuide(), step: 1 },
      { ...defaultGuide(), accountId: "not allowed" },
    ]) {
      expect(guideSchema.safeParse(value).success).toBe(false);
    }
  });
  it("round trips local progress and recovers from corrupt or unavailable storage", () => {
    let raw: string | null = null;
    const storage = {
      getItem: (key: string) => (key === guideStorageKey ? raw : null),
      setItem: (key: string, value: string) => {
        expect(key).toBe(guideStorageKey);
        raw = value;
      },
    };
    expect(loadGuide(storage).preferences).toEqual(defaultGuide());
    const current = transitionGuide(transitionGuide(defaultGuide(), "start"), "next");
    saveGuide(storage, current);
    expect(loadGuide(storage).preferences).toEqual(current);
    for (const invalid of ["{bad", "x".repeat(2049)]) {
      raw = invalid;
      expect(loadGuide(storage).preferences).toEqual(defaultGuide());
      expect(loadGuide(storage).warning).toBeTruthy();
    }
    expect(
      loadGuide({
        getItem: () => {
          throw new Error("blocked");
        },
      }).preferences,
    ).toEqual(defaultGuide());
    expect(() =>
      saveGuide(
        {
          setItem: () => {
            throw new Error("quota");
          },
        },
        current,
      ),
    ).toThrow();
  });
});

describe("dashboard resource boundaries", () => {
  const props = { empty: "No campaigns yet", description: "Service is not connected." };
  it("distinguishes unavailable, confirmed-empty and loading states", () => {
    const render = (state: "unavailable" | "empty" | "loading") =>
      renderToStaticMarkup(createElement(ResourceState, { ...props, state }));
    expect(render("unavailable")).toContain("Service is not connected.");
    expect(render("unavailable")).not.toContain("No campaigns yet");
    expect(render("empty")).toContain("No campaigns yet");
    expect(render("loading")).toContain('aria-busy="true"');
    expect(render("loading")).toContain("<progress");
  });
  it("shows a recovery action only when a real retry handler is supplied", () => {
    const without = renderToStaticMarkup(
      createElement(ResourceState, { ...props, state: "error" }),
    );
    expect(without).toContain('role="alert"');
    expect(without).not.toContain("Retry");
    const withRetry = renderToStaticMarkup(
      createElement(ResourceState, { ...props, state: "error", onRetry: () => {} }),
    );
    expect(withRetry).toContain("Retry");
  });
});
