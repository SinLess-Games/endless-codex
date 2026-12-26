import { describe, expect, it, vi } from "vitest";
import { DEVELOPMENT_ORIGIN } from "@/shared/constants/application";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";

const valid = vi.fn(async () => "verified-subject");
const invalid = vi.fn(async () => null);
const local = "http://localhost:5173";
const request = (url = DEVELOPMENT_ORIGIN, assertion?: string) =>
  new Request(url + "/api/v1/auth/providers", {
    headers: assertion ? { "Cf-Access-Jwt-Assertion": assertion } : {},
  });

describe("hosted authentication preview origin", () => {
  it("preserves the exact loopback preview in development and test", async () => {
    for (const mode of ["development", "test"] as const)
      expect(await readAuthPreviewOrigin(request(local), local, mode, undefined, valid)).toBe(
        local,
      );
    expect(
      await readAuthPreviewOrigin(request("http://localhost:5174"), local, "test", true, valid),
    ).toBeNull();
  });
  it("requires explicit hosted opt-in and verified development Access identity", async () => {
    expect(
      await readAuthPreviewOrigin(
        request(DEVELOPMENT_ORIGIN, "valid"),
        DEVELOPMENT_ORIGIN,
        "development",
        "true",
        valid,
      ),
    ).toBe(DEVELOPMENT_ORIGIN);
    expect(
      await readAuthPreviewOrigin(request(), DEVELOPMENT_ORIGIN, "development", "true", valid),
    ).toBeNull();
    expect(
      await readAuthPreviewOrigin(
        request(DEVELOPMENT_ORIGIN, "fake"),
        DEVELOPMENT_ORIGIN,
        "development",
        "true",
        invalid,
      ),
    ).toBeNull();
    expect(
      await readAuthPreviewOrigin(
        request(DEVELOPMENT_ORIGIN, "valid"),
        DEVELOPMENT_ORIGIN,
        "development",
        "false",
        valid,
      ),
    ).toBeNull();
  });
  it("rejects production, staging, hosted test, and origin mismatches", async () => {
    for (const mode of ["production", "staging", "test"] as const)
      expect(
        await readAuthPreviewOrigin(
          request(DEVELOPMENT_ORIGIN, "valid"),
          DEVELOPMENT_ORIGIN,
          mode,
          "true",
          valid,
        ),
      ).toBeNull();
    expect(
      await readAuthPreviewOrigin(
        request("https://endless-codex.com", "valid"),
        DEVELOPMENT_ORIGIN,
        "development",
        "true",
        valid,
      ),
    ).toBeNull();
    expect(
      await readAuthPreviewOrigin(
        request(DEVELOPMENT_ORIGIN, "valid"),
        "https://evil.example",
        "development",
        "true",
        valid,
      ),
    ).toBeNull();
  });
});
