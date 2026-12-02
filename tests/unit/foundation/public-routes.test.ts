import { describe, expect, it } from "vitest";
import { publicHref, publicRoutes, resolvePublicRoute } from "@/ui/public/routes";

describe("public routes", () => {
  it("maps every known web and native route", () => {
    for (const route of Object.keys(publicRoutes) as (keyof typeof publicRoutes)[]) {
      expect(resolvePublicRoute(publicHref(route, false), "", false)).toBe(route);
      expect(resolvePublicRoute("/", publicHref(route, true).slice(1), true)).toBe(route);
    }
  });
  it("recognizes the packaged asset entry and trailing slash", () => {
    expect(resolvePublicRoute("/index.html", "", true)).toBe("/");
    expect(resolvePublicRoute("/features/", "", false)).toBe("/features");
  });
  it("rejects unknown paths, API paths and object properties", () => {
    for (const path of [
      "/missing",
      "/api/v1/trpc",
      "/__proto__",
      "/constructor",
      "/profile/example",
    ]) {
      expect(resolvePublicRoute(path, "", false)).toBeNull();
      expect(resolvePublicRoute("/", "#" + path, true)).toBeNull();
    }
  });
  it("ignores web fragments as routing instructions", () => {
    expect(resolvePublicRoute("/features", "#/admin", false)).toBe("/features");
  });
});
