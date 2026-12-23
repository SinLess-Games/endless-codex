/* global document, innerWidth, innerHeight, getComputedStyle, window */
// Built browser and desktop-origin simulation against the actual local Worker.
// All browser requests are intercepted; no production network or secrets.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
const require = createRequire(import.meta.url);
const { Miniflare, convertV4MiniflareOptions } = createRequire(
  require.resolve("wrangler/package.json"),
)("miniflare");
const root = new URL("../../", import.meta.url);
// Check emitted files, not just whether the internal review text is hidden in the DOM.
const client = new URL("dist/client/", root);
const internalDraftMarkers = [
  "Internal legal review draft",
  "Confirm completed registration",
  "internal release decision register",
  "This document is prepared for internal review and legal counsel",
  "These Terms are prepared for internal review and legal counsel",
  "This agreement is prepared for internal review and legal counsel",
  "This is an internal draft for legal and release review",
  "Copyright-chain audit",
];
for (const entry of await readdir(client, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile() || !/\.(?:js|mjs|html|json|map|md|txt)$/i.test(entry.name)) continue;
  const contents = await readFile(entry.parentPath + "/" + entry.name, "utf8");
  for (const marker of internalDraftMarkers) {
    assert.ok(!contents.includes(marker), "Internal legal draft must not ship: " + entry.name);
  }
}
console.log("PASS: internal legal drafts excluded from emitted client assets");
const config = JSON.parse(
  await readFile(new URL("dist/endless_codex/wrangler.json", root), "utf8"),
);
const script = await readFile(new URL("dist/endless_codex/index.js", root), "utf8");
const tauri = JSON.parse(await readFile(new URL("src-tauri/tauri.conf.json", root), "utf8"));
const csp = Object.entries(tauri.app.security.csp)
  .map(([key, value]) => key + " " + value)
  .join("; ");
const production = "https://endless-codex.com";
const desktop = "http://tauri.localhost";
const api = "/api/v1/trpc";
const mf = new Miniflare(
  convertV4MiniflareOptions({
    host: "127.0.0.1",
    port: 0,
    cf: false,
    workers: [
      {
        name: "trpc-local",
        modules: true,
        script,
        compatibilityDate: config.compatibility_date,
        compatibilityFlags: config.compatibility_flags,
        bindings: { APP_ENV: "test", LOG_LEVEL: "error" },
        ratelimits: {
          ANONYMOUS_RATE_LIMITER: { namespace_id: "trpc-anon", simple: { limit: 60, period: 60 } },
          HEALTH_RATE_LIMITER: { namespace_id: "trpc-health", simple: { limit: 120, period: 60 } },
        },
        assets: {
          directory: fileURLToPath(new URL("dist/client/", root)),
          run_worker_first: config.assets.run_worker_first,
          routerConfig: {
            has_user_worker: true,
            static_routing: { user_worker: config.assets.run_worker_first },
          },
          assetConfig: { not_found_handling: config.assets.not_found_handling },
        },
        outboundService: () => {
          throw new Error("Outbound network prohibited");
        },
      },
    ],
  }),
);
let browser;
try {
  const local = (await mf.ready).origin;
  const headers = { "CF-Connecting-IP": "192.0.2.1" };
  const dispatch = (path, init = {}) =>
    mf.dispatchFetch(local + path, { ...init, headers: { ...headers, ...init.headers } });
  const navigation = { headers: { "Sec-Fetch-Mode": "navigate", Accept: "text/html" } };
  const spa = await dispatch("/campaigns/local-fixture", navigation);
  assert.equal(spa.status, 200);
  assert.match(await spa.text(), /id="root"/);
  for (const path of ["/api/unknown", "/api/v1/missing"]) {
    const res = await dispatch(path, navigation);
    assert.equal(res.status, 404);
    assert.match(res.headers.get("content-type"), /application\/json/);
    assert.doesNotMatch(await res.text(), /<html/i);
  }
  const ids = [];
  for (const path of [api + "/system.ping", api + "/system.version"]) {
    const res = await dispatch(path);
    assert.equal(res.status, 200);
    ids.push(res.headers.get("x-request-id"));
    assert.ok((await res.json()).result.data);
  }
  assert.ok(ids.every(Boolean) && ids[0] !== ids[1]);
  for (const origin of ["tauri://localhost", desktop]) {
    const res = await dispatch(api + "/system.version", { headers: { Origin: origin } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("access-control-allow-origin"), origin);
    const preflight = await dispatch(api + "/system.version", {
      method: "OPTIONS",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization",
      },
    });
    assert.equal(preflight.status, 204);
    assert.equal(preflight.headers.get("access-control-allow-origin"), origin);
  }
  const bad = await dispatch(
    api +
      "/system.ping?input=" +
      encodeURIComponent(JSON.stringify({ unexpected: "private-fixture" })),
  );
  assert.equal(bad.status, 400);
  const error = await bad.json();
  assert.equal(error.error.data.code, "BAD_REQUEST");
  assert.equal(error.error.data.requestId, bad.headers.get("x-request-id"));
  assert.ok(!JSON.stringify(error).includes("private-fixture"));
  assert.ok(!("stack" in error.error.data));
  console.log(
    "PASS: actual workerd SPA/API routing, version contract, CORS/preflight and sanitized correlation",
  );
  browser = await chromium.launch({
    headless: true,
    ...(process.env.TRPC_TEST_CHROMIUM ? { executablePath: process.env.TRPC_TEST_CHROMIUM } : {}),
  });
  for (const packaged of [false, true]) {
    const context = await browser.newContext({ serviceWorkers: "block" });
    // Use the public hostname for the browser surface, not loopback: loopback
    // deliberately enables account previews. Every request is intercepted below
    // and dispatched to Miniflare; no request reaches the live public website.
    const pageOrigin = packaged ? desktop : production;
    const apiOrigin = production;
    if (packaged)
      await context.addInitScript(() => {
        globalThis.isTauri = true;
      });
    const calls = [];
    const unexpected = [];
    let fail = false;
    await context.route("**/*", async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      const isApi = url.pathname.startsWith("/api/");
      if ((isApi && url.origin !== apiOrigin) || (!isApi && url.origin !== pageOrigin)) {
        unexpected.push(url.origin);
        return route.abort();
      }
      if (isApi) {
        calls.push({ method: req.method(), path: url.pathname, origin: req.headers().origin });
        if (fail) return route.abort();
      }
      const response = await dispatch(url.pathname + url.search, {
        method: req.method(),
        headers: await req.allHeaders(),
      });
      const resultHeaders = Object.fromEntries(response.headers);
      delete resultHeaders["content-encoding"];
      delete resultHeaders["content-length"];
      if (packaged && !isApi && req.isNavigationRequest())
        resultHeaders["content-security-policy"] = csp;
      return route.fulfill({
        status: response.status,
        headers: resultHeaders,
        body: Buffer.from(await response.arrayBuffer()),
      });
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto(pageOrigin);
    await page.getByRole("heading", { name: "Forge Infinite Adventures" }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    const heroImage = page.getByRole("img", {
      name: /Two adventurers overlooking floating castles/,
    });
    await heroImage.evaluate((el) => el.decode());
    assert.ok(
      await heroImage.evaluate(
        (el) => el.complete && el.naturalWidth > 0 && el.currentSrc.includes("celestial-realm-"),
      ),
    );
    assert.equal(calls.length, 0);
    const hero = page.locator(".site-hero");
    const primary = page.getByRole("link", { name: "Start Your Adventure" });
    assert.ok(await primary.evaluate((el) => el.getBoundingClientRect().height >= 44));
    await page.setViewportSize({ width: 1648, height: 928 });
    for (const title of ["Create Worlds", "Run & Play Together", "Explore Game Systems"]) {
      const link = page.getByRole("link", { name: title, exact: true });
      assert.ok(await link.evaluate((el) => el.getBoundingClientRect().height >= 44));
    }
    await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
    assert.equal(await page.locator(".site-hero-art").isVisible(), false);

    assert.equal(
      await hero.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length),
      1,
    );
    await primary.focus();
    assert.ok(await primary.evaluate((el) => getComputedStyle(el).outlineStyle !== "none"));
    await page.emulateMedia({ forcedColors: "none", reducedMotion: "no-preference" });
    assert.ok(await heroImage.isVisible());
    console.log(
      "PASS: decorative artwork suppressed in forced colors, visible focus and 44px action targets",
    );
    await page.evaluate(() => {
      document.activeElement?.blur();
      window.scrollTo(0, 0);
    });
    if (!packaged && process.env.PUBLIC_SITE_SCREENSHOT) {
      await page.setViewportSize({ width: 1648, height: 928 });
      await page.screenshot({ path: process.env.PUBLIC_SITE_SCREENSHOT, fullPage: true });
    }
    // The reference composition must fit the first screen at the reference
    // size and at the owner's shorter desktop viewport. Never clip content.
    for (const [width, height] of [
      [1648, 928],
      [1366, 685],
    ]) {
      await page.setViewportSize({ width, height });
      const bounds = await page.evaluate(() => {
        const rect = (selector) => {
          const { x, y, width, height, bottom } = document
            .querySelector(selector)
            .getBoundingClientRect();
          return { x, y, width, height, bottom };
        };
        return {
          panel: rect(".site-hero-panel"),
          cards: rect(".site-feature-grid"),
          strip: rect(".site-benefits"),
        };
      });
      console.log("Mockup composition " + width + "x" + height + ": " + JSON.stringify(bounds));
      assert.ok(bounds.panel.x >= width * 0.45, "Hero panel must remain on the right");
      assert.ok(
        bounds.cards.bottom <= height + 1,
        "Feature cards must be above the fold at " + width + "x" + height,
      );
      assert.ok(
        bounds.strip.bottom <= height + 1,
        "Capability strip must be above the fold at " + width + "x" + height,
      );
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1),
        "Homepage must not scroll at " + width + "x" + height,
      );
      const spacing = await page.locator(".site-utility-trigger").evaluate((button) => {
        const rect = button.getBoundingClientRect();
        const strip = button.parentElement.getBoundingClientRect();
        const previous = button.previousElementSibling.getBoundingClientRect();
        return {
          top: rect.top - strip.top,
          bottom: strip.bottom - rect.bottom,
          gap: rect.left - previous.right,
          height: rect.height,
        };
      });
      assert.ok(
        spacing.top >= 6 && spacing.bottom >= 6,
        "Utility button needs breathing room inside the strip",
      );
      assert.ok(
        spacing.gap >= 12 && spacing.height >= 44,
        "Utility button needs separation and a full touch target",
      );
      if (!packaged && width === 1366 && process.env.PUBLIC_SITE_COMPACT_SCREENSHOT) {
        await page.screenshot({ path: process.env.PUBLIC_SITE_COMPACT_SCREENSHOT });
      }
    }
    for (const width of [320, 390, 768, 1280, 1648]) {
      await page.setViewportSize({ width, height: 928 });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        "Homepage overflows at " + width,
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await heroImage.evaluate((el) => el.decode());
    assert.ok(await heroImage.evaluate((el) => el.currentSrc.includes("celestial-realm-640")));
    if (!packaged && process.env.PUBLIC_SITE_MOBILE_SCREENSHOT) {
      await page.screenshot({ path: process.env.PUBLIC_SITE_MOBILE_SCREENSHOT, fullPage: true });
    }
    for (const [width, height] of [
      [390, 844],
      [320, 568],
      [768, 1024],
    ]) {
      await page.setViewportSize({ width, height });
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1),
        "Compact home must not scroll at " + width + "x" + height,
      );
      await page.getByRole("link", { name: "Explore Features" }).waitFor();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const utility = page.getByRole("button", { name: "More & privacy" });
    await utility.click();
    const utilityDialog = page.getByRole("dialog", { name: "Endless Codex" });
    await utilityDialog.getByRole("link", { name: "Service Status" }).waitFor();
    await utilityDialog.getByRole("link", { name: "Privacy Policy", exact: true }).waitFor();
    await utilityDialog.getByRole("link", { name: "Terms of Use", exact: true }).waitFor();
    const utilityNav = utilityDialog.getByRole("navigation", {
      name: "Additional site navigation",
    });
    for (const width of [390, 320, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      const layout = await utilityNav.evaluate((nav) => {
        const items = [...nav.querySelectorAll("a")].map((link) => link.getBoundingClientRect());
        return {
          columnGap: items[1].left - items[0].right,
          rowGap: items[2].top - items[0].bottom,
          minHeight: Math.min(...items.map((item) => item.height)),
          lastWidth: items.at(-1).width,
          navWidth: nav.getBoundingClientRect().width,
          overflow: nav.scrollWidth > nav.clientWidth,
        };
      });
      assert.ok(layout.columnGap >= 12 && layout.rowGap >= 12, "Utility menu button spacing");
      assert.ok(
        layout.minHeight >= 44 && !layout.overflow,
        "Utility links must fit and remain touch accessible",
      );
      assert.ok(
        Math.abs(layout.lastWidth - layout.navWidth) <= 1,
        "Last utility link spans both columns",
      );
    }
    await page.setViewportSize({ width: 390, height: 844 });
    console.log("PASS: utility strip padding and modal button spacing");

    if (await page.locator('[data-slot="button-tooltip"]').count()) {
      await page.keyboard.press("Escape");
      await page.locator('[data-slot="button-tooltip"]').waitFor({ state: "hidden" });
    }
    await page.keyboard.press("Escape");
    await utilityDialog.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () => document.activeElement === document.querySelector(".site-utility-trigger"),
    );
    // Exercise real links in both document-path and native-fragment navigation.
    for (const [path, title] of [
      ["privacy-policy", "Privacy Policy"],
      ["terms-of-use", "Terms of Use"],
      ["eula", "EULA"],
      ["licenses", "Licenses & attributions"],
    ]) {
      await utility.click();
      await utilityDialog.getByRole("link", { name: title, exact: true }).click();
      await page.getByRole("heading", { name: title, level: 1, exact: true }).waitFor();
      assert.ok(page.url().endsWith((packaged ? "/#/" : "/") + path));
      await page.getByRole("heading", { name: "Pending approval" }).waitFor();
      assert.equal(
        await page.getByRole("article", { name: "Internal legal review draft" }).count(),
        0,
      );
      const legalNav = page.getByRole("navigation", { name: "Related legal pages" });
      const other = title === "Privacy Policy" ? "Terms of Use" : "Privacy Policy";
      await legalNav.getByRole("link", { name: other, exact: true }).click();
      await page.getByRole("heading", { name: other, level: 1, exact: true }).waitFor();
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          "Legal page must reflow without horizontal overflow",
        );
      }
      await page
        .getByRole("navigation", { name: "Related legal pages" })
        .getByRole("link", { name: "Legal overview" })
        .click();
      await page.getByRole("heading", { name: "Legal", level: 1, exact: true }).waitFor();
      for (const name of ["Privacy Policy", "Terms of Use", "EULA", "Licenses & attributions"]) {
        await page.getByRole("main").getByRole("link", { name, exact: true }).waitFor();
        await page
          .getByRole("navigation", { name: "Footer navigation" })
          .getByRole("link", { name, exact: true })
          .waitFor();
      }
      await page.getByRole("main").getByRole("link", { name: "Return home", exact: true }).click();
      await page.getByRole("heading", { name: "Forge Infinite Adventures" }).waitFor();
      await page.setViewportSize({ width: 390, height: 844 });
    }
    console.log("PASS: legal navigation, approval boundary and responsive layout");
    const menu = page.locator(".site-menu-toggle");
    await menu.click();
    assert.equal(await menu.getAttribute("aria-expanded"), "true");
    await page.keyboard.press("Escape");
    assert.equal(await menu.getAttribute("aria-expanded"), "false");
    await menu.click();
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Features" })
      .click();
    await page.getByRole("heading", { name: "Features", exact: true }).waitFor();
    assert.ok(page.url().endsWith(packaged ? "/#/features" : "/features"));
    await page.getByRole("link", { name: "Skip to main content" }).focus();
    await page.keyboard.press("Enter");
    assert.equal(await page.locator("main").evaluate((el) => el === document.activeElement), true);
    assert.ok(page.url().endsWith(packaged ? "/#/features" : "/features"));
    await page.goBack();
    await page.getByRole("heading", { name: "Forge Infinite Adventures" }).waitFor();
    await page.setViewportSize({ width: 1280, height: 800 });
    const directRoutes = [
      ["systems", "Game Systems"],
      ["pricing", "Pricing"],
      ["downloads", "Downloads"],
      ["community", "Community"],
      ["roadmap", "Roadmap"],
      ["changelog", "Changelog"],
      ["help", "Help Center"],
      ["status", "Service Status"],
      ["about", "About"],
      ["legal", "Legal"],
      ["privacy-policy", "Privacy Policy"],
      ["terms-of-use", "Terms of Use"],
      ["eula", "EULA"],
      ["licenses", "Licenses & attributions"],
      ["demo", "Interactive Demo"],
      ["login", "Sign In"],
      ["register", "Registration"],
      ["app", "Application"],
      ["admin", "Administration"],
      ["not-a-page", "Page not found"],
    ];
    for (const [path, heading] of directRoutes) {
      await page.goto(pageOrigin + (packaged ? "/#/" : "/") + path);
      await page.getByRole("heading", { name: heading, exact: true, level: 1 }).waitFor();
      assert.equal(await page.locator("input[type=password]").count(), 0);
      if (["privacy-policy", "terms-of-use", "eula", "licenses"].includes(path)) {
        await page.getByRole("heading", { name: "Pending approval" }).waitFor();
        assert.equal(
          await page.getByRole("article", { name: "Internal legal review draft" }).count(),
          0,
        );
        const related = page.getByRole("navigation", { name: "Related legal pages" });
        await related
          .getByRole("link", {
            name: path === "privacy-policy" ? "Terms of Use" : "Privacy Policy",
          })
          .waitFor();
      }
      for (const width of [320, 1280]) {
        await page.setViewportSize({ width, height: 800 });
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
          "No horizontal overflow on " + path + " at " + width,
        );
      }
      if (path === "pricing") {
        const plans = page.locator(".site-price-card");
        assert.equal(await plans.count(), 4);
        for (const price of ["$0", "$9.99", "$99.99", "$399.99"]) {
          await plans.getByText(price, { exact: false }).first().waitFor();
        }
        assert.equal(await plans.getByText("Not available for purchase").count(), 4);
      }
      if (path === "licenses") {
        const notice = page
          .getByRole("main")
          .getByRole("link", { name: "Read the Inter font license" });
        assert.equal(await notice.getAttribute("href"), "/licenses/inter-OFL.txt");
      }
      if (path === "community") {
        const main = page.getByRole("main");
        const footer = page.getByRole("navigation", { name: "Footer navigation" });
        const destinations = [
          ["Join Discord", "Discord", "https://discord.gg/q8YePmsK3r"],
          [
            "View GitHub repository",
            "GitHub (access required)",
            "https://github.com/SinLess-Games/endless-codex",
          ],
        ];
        for (const [label, footerLabel, url] of destinations) {
          if (packaged) {
            await main.getByText(url, { exact: true }).waitFor();
            assert.equal(await main.getByRole("link", { name: new RegExp(label) }).count(), 0);
          } else {
            for (const link of [
              main.getByRole("link", { name: label + " (opens in a new tab)" }),
              footer.getByRole("link", { name: footerLabel + " (opens in a new tab)" }),
            ]) {
              assert.equal(await link.getAttribute("href"), url);
              assert.equal(await link.getAttribute("target"), "_blank");
              assert.equal(await link.getAttribute("rel"), "noopener noreferrer");
            }
          }
        }
        await main.getByText(/currently private and requires authorized GitHub access/).waitFor();
        if (packaged) {
          assert.equal(
            await footer.getByRole("link", { name: "Community", exact: true }).getAttribute("href"),
            "/#/community",
          );
        }
        console.log(
          "PASS: official Discord and GitHub destinations, private repository notice and native safe fallback",
        );
      }
    }
    assert.equal(calls.length, 0);
    await page.goto(pageOrigin + (packaged ? "/#/" : "/"));
    await page.getByRole("heading", { name: "Forge Infinite Adventures" }).waitFor();
    console.log(
      "PASS: homepage art, responsive navigation, skip link, history, public route entry and unavailable protected pages (" +
        (packaged ? "simulated native" : "web") +
        ")",
    );
    await page.getByRole("button", { name: "More & privacy" }).click();
    await page
      .getByRole("dialog", { name: "Endless Codex" })
      .getByRole("link", { name: "Service Status" })
      .click();
    await page.getByRole("heading", { name: "Service Status", exact: true, level: 1 }).waitFor();
    const button = page.getByRole("button", { name: "Check API connection" });
    await button.waitFor();
    assert.equal(calls.length, 0);
    await button.click();
    await page
      .getByTestId("api-connection")
      .getByText(/Connected: v1, server/)
      .waitFor();
    const get = calls.filter((call) => call.method === "GET");
    assert.equal(get.length, 1);
    assert.match(decodeURIComponent(get[0].path), /system\.(ping|version),system\.(ping|version)/);
    if (packaged) assert.equal(get[0].origin, desktop);
    fail = true;
    await button.click();
    await page.getByText("API unavailable. Try again.", { exact: true }).waitFor();
    fail = false;
    await button.click();
    await page.getByText(/Connected: v1, server/).waitFor();
    assert.deepEqual(unexpected, []);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(
      "PASS: " +
        (packaged ? "simulated Tauri Chromium origin/CSP" : "same-origin browser") +
        " typed batched diagnostic, failure and recovery",
    );
  }
} finally {
  await browser?.close();
  await mf.dispose();
}
