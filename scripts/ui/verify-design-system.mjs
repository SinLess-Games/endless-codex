/* global document, getComputedStyle, innerWidth */
// Local gallery only. No Worker, AI, account data, dotenv or external traffic.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";

const server = await createServer({
  configFile: fileURLToPath(new URL("./preview.config.mts", import.meta.url)),
  server: { port: 0, strictPort: true },
  envFile: false,
});
let browser;
try {
  await server.listen();
  const address = server.httpServer.address();
  assert.ok(address && typeof address === "object");
  const origin = "http://127.0.0.1:" + address.port;
  browser = await chromium.launch({
    headless: true,
    ...(process.env.UI_TEST_CHROMIUM ? { executablePath: process.env.UI_TEST_CHROMIUM } : {}),
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    serviceWorkers: "block",
  });
  const unexpected = [];
  await context.route("**/*", (route) => {
    if (new URL(route.request().url()).origin !== origin) {
      unexpected.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  await page.getByRole("heading", { name: "The Celestial Design System" }).waitFor();
  await page.evaluate(() => document.fonts.ready);

  const rgb = (hex) => {
    assert.match(hex, /^#[0-9a-f]{6}$/i);
    return [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  };
  const luminance = (hex) =>
    rgb(hex)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => {
    const values = [luminance(a), luminance(b)].sort((a, b) => b - a);
    return (values[0] + 0.05) / (values[1] + 0.05);
  };
  const vars = async (locator) =>
    locator.evaluate((el) => {
      const style = getComputedStyle(el);
      const keys = [
        "background",
        "foreground",
        "card",
        "card-foreground",
        "popover",
        "popover-foreground",
        "primary",
        "primary-foreground",
        "secondary",
        "secondary-foreground",
        "muted",
        "muted-foreground",
        "accent",
        "accent-foreground",
        "destructive",
        "destructive-foreground",
        "border",
        "input",
        "ring",
        "success",
        "warning",
        "info",
        "ornament",
      ];
      return Object.fromEntries(
        keys.map((key) => [key, style.getPropertyValue("--" + key).trim()]),
      );
    });
  const textPairs = [
    ["foreground", "background"],
    ["card-foreground", "card"],
    ["popover-foreground", "popover"],
    ["primary-foreground", "primary"],
    ["secondary-foreground", "secondary"],
    ["muted-foreground", "muted"],
    ["accent-foreground", "accent"],
    ["destructive-foreground", "destructive"],
    ["muted-foreground", "card"],
    ["muted-foreground", "background"],
    ["primary", "card"],
    ["success", "card"],
    ["warning", "card"],
    ["info", "card"],
    ["destructive", "card"],
    ["ornament", "background"],
  ];
  const controlPairs = [
    ["input", "background"],
    ["input", "card"],
    ["ring", "background"],
    ["ring", "card"],
    ["border", "card"],
  ];
  let minText = Infinity;
  let minControl = Infinity;
  const surfaces = ["cinematic", "refined", "professional"];
  for (const scheme of ["dark", "light"]) {
    if (scheme === "light")
      await page.getByRole("button", { name: "Light application surfaces" }).click();
    for (const surface of surfaces) {
      const panel = page.getByTestId(surface);
      const colors = await vars(panel);
      for (const [a, b] of textPairs) {
        const value = ratio(colors[a], colors[b]);
        minText = Math.min(minText, value);
        assert.ok(value >= 4.5, surface + "/" + scheme + " text " + a + "/" + b + ": " + value);
      }
      for (const [a, b] of controlPairs) {
        const value = ratio(colors[a], colors[b]);
        minControl = Math.min(minControl, value);
        assert.ok(value >= 3, surface + "/" + scheme + " control " + a + "/" + b + ": " + value);
      }
      const actual = await panel.evaluate((el) => ({
        background: getComputedStyle(el).backgroundColor,
        scheme: getComputedStyle(el).colorScheme,
        buttonHeight: el.querySelector("button").getBoundingClientRect().height,
        font: getComputedStyle(el).fontFamily,
        heading: getComputedStyle(el.querySelector("h2")).fontFamily,
      }));
      assert.equal(
        actual.background,
        "rgb(" +
          rgb(colors.background)
            .map((v) => Math.round(v * 255))
            .join(", ") +
          ")",
      );
      assert.equal(actual.scheme, surface === "cinematic" ? "dark" : scheme);
      assert.ok(actual.buttonHeight >= 44, surface + " target height: " + actual.buttonHeight);
      assert.match(actual.font, /Inter Variable/);
      assert.match(actual.heading, surface === "cinematic" ? /Georgia/ : /Inter Variable/);
    }
  }
  console.log(
    "PASS: computed semantic contrast; minimum text " +
      minText.toFixed(2) +
      ":1, controls " +
      minControl.toFixed(2) +
      ":1; scoped light/dark and typography",
  );

  const admin = page.getByTestId("professional");
  const name = admin.getByLabel("Example name");
  await name.fill("x");
  assert.equal(await name.getAttribute("aria-invalid"), "true");
  await name.fill("Example");
  assert.equal(await name.getAttribute("aria-invalid"), "false");
  const toggle = admin.getByRole("switch", { name: "Example preference" });
  await toggle.focus();
  await page.keyboard.press("Space");
  assert.equal(await toggle.getAttribute("aria-checked"), "true");
  assert.ok(await toggle.evaluate((el) => getComputedStyle(el).outlineStyle !== "none"));
  await page.getByRole("button", { name: "High contrast borders" }).click();
  await page.getByRole("button", { name: "Reduced motion" }).click();
  await page.getByRole("button", { name: "Right-to-left preview" }).click();
  const high = await vars(admin);
  assert.equal(high.ring, high.foreground);
  assert.equal(high.input, high.foreground);
  const trigger = admin.getByRole("button", { name: "Open dialog" });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Component preview dialog" });
  await dialog.waitFor();
  assert.equal(await dialog.getAttribute("data-ui-surface"), "professional");
  assert.equal(await dialog.getAttribute("data-ui-scheme"), "light");
  assert.equal(await dialog.getAttribute("dir"), "rtl");
  assert.equal(await dialog.getAttribute("data-ui-contrast"), "high");
  assert.equal(await dialog.getAttribute("data-ui-motion"), "reduced");
  assert.equal((await vars(dialog)).background, high.background);
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    assert.ok(await dialog.evaluate((el) => el.contains(document.activeElement)));
  }
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate((el) => document.activeElement === el));
  await page.getByRole("button", { name: "Reduced motion" }).click();
  await page.emulateMedia({ reducedMotion: "reduce" });
  assert.equal(
    await page
      .getByTestId("cinematic")
      .evaluate((el) => getComputedStyle(el).getPropertyValue("--ui-duration").trim()),
    "0ms",
  );
  console.log(
    "PASS: input validation, accessible switch, visible focus, dialog focus trap/return, scoped portal, RTL and motion preference",
  );

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      "horizontal overflow at " + width,
    );
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log("PASS: responsive 320/390/768/1280px reflow; no page errors or external requests");
  if (process.env.UI_TEST_SCREENSHOT)
    await page.screenshot({ path: process.env.UI_TEST_SCREENSHOT, fullPage: true });
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
