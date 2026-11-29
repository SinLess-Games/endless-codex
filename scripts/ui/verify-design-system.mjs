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
  if (process.env.UI_TEST_SCREENSHOT)
    await page.screenshot({ path: process.env.UI_TEST_SCREENSHOT, fullPage: true });

  if (process.env.UI_TEST_MOBILE_SCREENSHOT) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: process.env.UI_TEST_MOBILE_SCREENSHOT, fullPage: true });
    await page.setViewportSize({ width: 1440, height: 1000 });
  }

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

  const forms = page.getByTestId("extended-forms");
  await forms.getByLabel("Sample presentation").selectOption("hybrid");
  const checkbox = forms.getByRole("checkbox", { name: "Captions" });
  assert.equal(await checkbox.evaluate((el) => getComputedStyle(el).borderTopWidth), "2px");
  await checkbox.check();
  assert.ok(await forms.getByRole("checkbox", { name: "Captions" }).isChecked());
  assert.ok(await forms.getByRole("checkbox", { name: "Unavailable sample" }).isDisabled());
  const comfortable = forms.getByRole("radio", { name: "Comfortable" });
  await comfortable.focus();
  await page.keyboard.press("ArrowDown");
  assert.ok(await forms.getByRole("radio", { name: "Compact" }).isChecked());
  await forms.getByRole("button", { name: "Apply preview choices" }).click();
  assert.equal(
    await forms.getByLabel("Preview notes").evaluate((el) => el.validity.valueMissing),
    true,
  );
  await forms.getByLabel("Preview notes").fill("Local test only");
  await forms.getByRole("button", { name: "Apply preview choices" }).click();
  await forms.getByText("Preview choices applied locally.").waitFor();

  const table = page.getByTestId("extended-table");
  const firstRecord = () => table.getByRole("row").nth(1).getByRole("cell").first().innerText();
  assert.equal(await firstRecord(), "Arcane Atlas");
  await table.getByRole("button", { name: "Pages" }).click();
  assert.equal(await firstRecord(), "Celestial Lantern");
  assert.equal(
    await table.getByRole("columnheader", { name: "Pages" }).getAttribute("aria-sort"),
    "ascending",
  );
  await table.getByRole("button", { name: "Pages" }).click();
  assert.equal(await firstRecord(), "Moonlit Archive");
  assert.equal(
    await table.getByRole("columnheader", { name: "Pages" }).getAttribute("aria-sort"),
    "descending",
  );
  await table.getByRole("button", { name: "Next" }).click();
  await table.getByText("Page 2 of 3").waitFor();
  await table.getByLabel("Filter sample records").fill("Artifact");
  await table.getByText("Page 1 of 1").waitFor();
  assert.ok(await table.getByRole("button", { name: "Next" }).isDisabled());
  await table.getByLabel("Filter sample records").fill("no match");
  await table.getByText("No matching records.").waitFor();
  await table.getByLabel("Filter sample records").fill("");

  const nav = page.getByTestId("extended-navigation");
  assert.equal(
    await nav.getByText("Extended components", { exact: true }).getAttribute("aria-current"),
    "page",
  );
  const overview = nav.getByRole("tab", { name: "Overview" });
  await overview.focus();
  await page.keyboard.press("ArrowRight");
  await nav.getByRole("tab", { name: "Details", selected: true }).waitFor();
  await nav.getByRole("tabpanel").getByText("Details of a local sample panel.").waitFor();
  await nav.locator("summary").focus();
  await page.keyboard.press("Enter");
  await nav.getByText("Expandable content uses the native disclosure element.").waitFor();
  assert.equal(
    await nav.getByRole("progressbar", { name: "Sample progress" }).getAttribute("value"),
    "65",
  );
  const ornaments = page.getByTestId("extended-ornaments");
  const reveal = page.getByTestId("celestial-reveal");
  assert.equal(
    await reveal.evaluate((el) => getComputedStyle(el).animationName),
    "celestial-reveal",
  );
  assert.equal(
    await ornaments
      .locator(".ui-celestial-divider svg")
      .first()
      .evaluate((el) => getComputedStyle(el).display),
    "block",
  );
  assert.equal(
    await page
      .getByTestId("nested-professional")
      .locator(".ui-celestial-divider svg")
      .evaluate((el) => getComputedStyle(el).display),
    "none",
  );
  console.log(
    "PASS: native form validation, keyboard choices, table sorting/filter/paging, panel navigation, progress and scoped ornaments",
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
  assert.equal(await reveal.evaluate((el) => getComputedStyle(el).animationName), "none");
  assert.equal(
    await ornaments
      .locator(".ui-celestial-divider svg")
      .first()
      .evaluate((el) => getComputedStyle(el).display),
    "none",
  );
  const detailsTab = nav.getByRole("tab", { name: "Details" });
  await detailsTab.focus();
  await page.keyboard.press("ArrowRight");
  await nav.getByRole("tab", { name: "Overview", selected: true }).waitFor();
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

  await page.emulateMedia({ forcedColors: "active" });
  assert.equal(await reveal.evaluate((el) => getComputedStyle(el).animationName), "none");
  assert.equal(await checkbox.evaluate((el) => getComputedStyle(el).appearance), "auto");
  assert.equal(
    await nav.getByRole("progressbar").evaluate((el) => getComputedStyle(el).appearance),
    "auto",
  );
  await page.emulateMedia({ forcedColors: "none", reducedMotion: "no-preference" });
  console.log("PASS: forced-colors native progress fallback and disabled decorative animation");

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
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
