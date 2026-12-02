import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import LegalDraft from "@/ui/public/LegalDraft";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("legal draft documents", () => {
  it("renders all privacy policy sections, lists and accessible retention table", () => {
    const html = renderToStaticMarkup(
      createElement(LegalDraft, { route: "/privacy-policy", native: false }),
    );
    expect(html.match(/<h2>/g)).toHaveLength(13);
    expect(html).toContain("13. Contact information");
    expect(html).toContain("<ul>");
    expect(html).toContain("<table>");
    expect(html.match(/scope="col"/g)).toHaveLength(2);
    expect(html.match(/<tbody><tr>|<\/tr><tr>/g)).toHaveLength(6);
    expect(html).toContain('aria-label="Proposed retention schedule"');
    expect(html).toContain("Not adopted");
    expect(html).not.toContain("<h1");
  });

  it.each([false, true])("renders terms with appropriate privacy links (native=%s)", (native) => {
    const html = renderToStaticMarkup(
      createElement(LegalDraft, { route: "/terms-of-use", native }),
    );
    expect(html.match(/<h2>/g)).toHaveLength(23);
    expect(html).toContain("23. Contact information");
    expect(html).toContain("USD 9.99 per month");
    expect(html).toContain("USD 99.99 per year");
    expect(html).toContain('href="' + (native ? "/#/privacy-policy" : "/privacy-policy") + '"');
    expect(html).not.toContain('href="./legal-release-decisions.md"');
    expect(html).toContain('href="' + (native ? "/#/eula" : "/eula") + '"');
    expect(html).toContain('href="' + (native ? "/#/licenses" : "/licenses") + '"');
  });
});

describe("additional legal drafts", () => {
  it("renders all EULA sections and links to related agreements", () => {
    const html = renderToStaticMarkup(createElement(LegalDraft, { route: "/eula", native: false }));
    expect(html.match(/<h2>/g)).toHaveLength(23);
    expect(html).toContain("23. Contact information");
    expect(html).toContain('href="/terms-of-use"');
    expect(html).toContain('href="/privacy-policy"');
  });
  it("preserves source attribution copyright blocks without activating research links", () => {
    const html = renderToStaticMarkup(
      createElement(LegalDraft, { route: "/licenses", native: true }),
    );
    expect(html).toContain("Source");
    expect(html).toContain("<pre");
    expect(html).toContain("15. COPYRIGHT NOTICE");
    expect(html).toContain("Wizards of the Coast");
    expect(html).not.toContain('href="https://');
  });
});

describe("legal page publication boundary", () => {
  it.each([
    ["/privacy-policy", "Privacy Policy", "/terms-of-use"],
    ["/terms-of-use", "Terms of Use", "/privacy-policy"],
    ["/eula", "EULA", "/privacy-policy"],
    ["/licenses", "Licenses &amp; attributions", "/privacy-policy"],
  ] as const)("renders internal content only in development: %s", async (route, heading, other) => {
    vi.stubEnv("DEV", true);
    vi.resetModules();
    const { LegalPage } = await import("@/ui/public/LegalPage");
    const html = renderToStaticMarkup(createElement(LegalPage, { route, native: false }));
    expect(html).toContain("<h1>" + heading + "</h1>");
    expect(html).toContain("Pending approval");
    expect(html).toContain('aria-label="Internal legal review draft"');
    expect(html).toContain('href="' + other + '"');
    expect(html).toContain('href="/legal"');
  });

  it.each([
    ["/privacy-policy", "Development preview and privacy", "/terms-of-use"],
    ["/terms-of-use", "Development preview and availability", "/privacy-policy"],
    ["/eula", "Software licensing and distribution", "/privacy-policy"],
    ["/licenses", "Verified bundled notice", "/privacy-policy"],
  ] as const)("does not expose internal draft in production: %s", async (route, heading, other) => {
    vi.stubEnv("DEV", false);
    vi.resetModules();
    const { LegalPage } = await import("@/ui/public/LegalPage");
    const html = renderToStaticMarkup(createElement(LegalPage, { route, native: true }));
    expect(html).toContain("Pending approval");
    expect(html).toContain(heading);
    expect(html).not.toContain("Internal legal review draft");
    expect(html).not.toContain("internal release decision register");
    expect(html).not.toContain("Confirm completed registration");
    expect(html).not.toContain("<form");
    expect(html).toContain('href="/#' + other + '"');
    expect(html).toContain('href="/#/"');
  });
});
