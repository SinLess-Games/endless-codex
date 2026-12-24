/* global document, getComputedStyle, innerWidth */
// Local gallery only. No Worker, AI, account data, dotenv or external traffic.
import assert from "node:assert/strict";
import { createServer } from "vite";
import { chromium } from "@playwright/test";
import { fileURLToPath } from "node:url";

const server = await createServer({
  configFile: fileURLToPath(new URL("./preview.config.mts", import.meta.url)),
  server: { port: 5189, strictPort: false },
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
  const focusedHint = page.locator('[data-slot="button-tooltip"]');
  await focusedHint.waitFor();
  await page.keyboard.press("Escape");
  await focusedHint.waitFor({ state: "hidden" });
  assert.equal(await dialog.isVisible(), true);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.waitForFunction((el) => document.activeElement === el, await trigger.elementHandle());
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
  await page.goto(origin + "/?preview=feature-flags");
  await page.getByRole("heading", { name: "Feature flags", exact: true }).waitFor();
  const billingFlag = page.getByRole("switch", { name: "Subscriptions and billing" });
  assert.equal(await billingFlag.getAttribute("aria-checked"), "false");
  await billingFlag.focus();
  await page.keyboard.press("Space");
  const confirm = page.getByRole("button", { name: "Confirm preview change" });
  assert.equal(await confirm.isDisabled(), true);
  await page.getByLabel("Reason for change").fill("Local release test");
  await confirm.click();
  assert.equal(await billingFlag.getAttribute("aria-checked"), "true");
  await page.getByRole("status").filter({ hasText: "updated in preview only" }).waitFor();
  await billingFlag.click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(await billingFlag.getAttribute("aria-checked"), "true");
  await page.getByLabel("Filter feature flags").fill("billing");
  assert.equal(await page.getByRole("switch").count(), 2);
  assert.equal(
    await page
      .getByRole("switch", { name: "Admin billing", exact: true })
      .getAttribute("aria-checked"),
    "false",
  );
  await page.reload();
  assert.equal(await billingFlag.getAttribute("aria-checked"), "false");
  await page.setViewportSize({ width: 320, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(
    "PASS: isolated feature-flag preview, confirmation, reason, cancellation, filter and reset",
  );
  await page.goto(origin + "/?preview=themes");
  await page.getByRole("heading", { name: "Personal themes" }).waitFor();
  const themePreview = page.getByTestId("theme-preview");
  const selectedTheme = page.getByLabel("Selected theme");
  await selectedTheme.selectOption("royal-gold");
  assert.equal(
    await themePreview.evaluate((el) =>
      getComputedStyle(el).getPropertyValue("--background").trim(),
    ),
    "#17130C",
  );
  await page.getByLabel("Theme name").fill("Browser test theme");
  await page.getByLabel("primary color", { exact: true }).fill("#7029cc");
  await page.getByRole("button", { name: "Save as new theme" }).click();
  await page.getByRole("status").filter({ hasText: "Theme saved" }).waitFor();
  const customId = await selectedTheme.inputValue();
  assert.ok(customId.startsWith("custom-"));
  await page.getByRole("button", { name: "Preview dialog" }).click();
  const themeDialog = page.getByRole("dialog", { name: "Themed dialog" });
  await themeDialog.waitFor();
  assert.equal(
    await themeDialog.evaluate((el) => getComputedStyle(el).getPropertyValue("--primary").trim()),
    "#7029cc",
  );
  if (await page.locator('[data-slot="button-tooltip"]').count()) {
    await page.keyboard.press("Escape");
    await page.locator('[data-slot="button-tooltip"]').waitFor({ state: "hidden" });
  }
  await page.keyboard.press("Escape");
  await themeDialog.waitFor({ state: "hidden" });
  await page.getByLabel("Background style").selectOption("gradient");
  await page.getByLabel("High contrast borders").check();
  assert.equal(
    await themePreview.evaluate((el) =>
      getComputedStyle(el).getPropertyValue("--personal-gradient").trim(),
    ),
    "none",
  );
  await page.getByLabel("High contrast borders").uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 2;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#442266";
    ctx.fillRect(0, 0, 2, 2);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const imageInput = page.locator('input[aria-label="Background image file"]');
  await imageInput.setInputFiles({
    name: "background.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await page.getByRole("status").filter({ hasText: "Background decoded and sanitized" }).waitFor();
  assert.match(
    await themePreview.evaluate((el) => getComputedStyle(el).getPropertyValue("--personal-image")),
    /data:image\/png;base64,/,
  );
  await page.getByLabel("Low stimulation").check();
  assert.equal(
    await themePreview.evaluate((el) =>
      getComputedStyle(el).getPropertyValue("--personal-image").trim(),
    ),
    "none",
  );
  await page.getByLabel("Low stimulation").uncheck();
  await page.getByRole("button", { name: "Save changes" }).click();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export JSON" }).click();
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), "endless-codex-theme.json");
  await page.reload();
  assert.equal(await selectedTheme.inputValue(), customId);
  assert.equal(await page.getByLabel("Theme name").inputValue(), "Browser test theme");
  await page.getByRole("button", { name: "Duplicate theme" }).click();
  assert.notEqual(await selectedTheme.inputValue(), customId);
  await page.getByRole("button", { name: "Delete theme" }).click();
  await page.getByRole("button", { name: "Confirm deletion" }).click();
  assert.equal(await selectedTheme.inputValue(), "celestial-dark");
  await page.locator('input[aria-label="Import theme file"]').setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":2}'),
  });
  await page.getByRole("status").filter({ hasText: "Import rejected" }).waitFor();
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      "Theme editor overflow at " + width,
    );
  }
  const exportedFile = await download.path();
  assert.ok(exportedFile);
  await page.locator('input[aria-label="Import theme file"]').setInputFiles(exportedFile);
  await page.getByRole("status").filter({ hasText: "Theme imported on this device" }).waitFor();
  assert.equal(await page.getByLabel("Theme name").inputValue(), "Browser test theme");
  await page.evaluate(() => localStorage.setItem("endless-codex.personal-themes.v1", "{broken"));
  await page.reload();
  assert.equal(await selectedTheme.inputValue(), "celestial-dark");
  await page.getByRole("status").filter({ hasText: "restored defaults" }).waitFor();
  await page.goto(origin + "/?preview=themes-disabled");
  await page.getByText("Theme editor is unavailable.").waitFor();
  assert.equal(await page.getByTestId("theme-preview").count(), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(
    "PASS: personal theme editor, scoped tokens and portal, persistence, export, rejection, accessibility, responsiveness and flag gate",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + "/?preview=shell");
  const shell = page.getByTestId("player-shell");
  const playerNav = page.getByRole("navigation", { name: "Player navigation", exact: true });
  await page.getByRole("heading", { name: "Dashboard", level: 1 }).waitFor();
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  await page.getByRole("button", { name: "Expand sidebar" }).waitFor();
  await page.getByLabel("Active workspace").selectOption("characterBuilder");
  assert.equal(await playerNav.getByRole("link").nth(1).getAttribute("aria-label"), "Characters");
  await playerNav.getByRole("link", { name: "Characters", exact: true }).click();
  await page.getByRole("heading", { name: "Characters", level: 1 }).waitFor();
  assert.equal(
    await playerNav
      .getByRole("link", { name: "Characters", exact: true })
      .getAttribute("aria-current"),
    "page",
  );
  await page.goBack();
  await page.getByRole("heading", { name: "Dashboard", level: 1 }).waitFor();
  await page.getByRole("button", { name: "Open command palette" }).click();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await palette.getByLabel("Search commands").fill("sttng");
  await palette.getByLabel("Search commands").press("Enter");
  await page.getByRole("heading", { name: "Settings", level: 1 }).waitFor();
  await palette.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.tagName === "H1");
  await page.getByRole("button", { name: "Open command palette" }).click();
  await palette.getByLabel("Search commands").fill("Switch to Dungeon Master");
  await palette.getByLabel("Search commands").press("Enter");
  await palette.waitFor({ state: "hidden" });
  assert.equal(await page.getByLabel("Active workspace").inputValue(), "dungeonMaster");
  await page.getByLabel("Active workspace").selectOption("characterBuilder");
  await page.getByLabel("Go to Settings", { exact: true }).selectOption("Alt+Shift+K");
  await page.getByRole("alert").filter({ hasText: "Shortcut conflict" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Save shortcuts" }).isDisabled(), true);
  await page.getByLabel("Go to Settings", { exact: true }).selectOption("Alt+Shift+S");
  await page.getByRole("button", { name: "Save shortcuts" }).click();
  await page.getByLabel("Selected theme").selectOption("royal-gold");
  assert.equal(
    await shell.evaluate((el) => getComputedStyle(el).getPropertyValue("--background").trim()),
    "#17130C",
  );
  await page.reload();
  await page.getByRole("heading", { name: "Settings", level: 1 }).waitFor();
  assert.equal(await page.getByLabel("Active workspace").inputValue(), "characterBuilder");
  assert.equal(
    await page.getByLabel("Go to Settings", { exact: true }).inputValue(),
    "Alt+Shift+S",
  );
  await page.getByRole("button", { name: "Expand sidebar" }).waitFor();
  await page.getByLabel("Theme name").focus();
  await page.keyboard.press("Alt+Shift+K");
  assert.equal(await palette.count(), 0);
  await page.getByRole("heading", { name: "Settings", level: 1 }).focus();
  await page.keyboard.press("Alt+Shift+K");
  await palette.waitFor();
  await palette.getByLabel("Search commands").fill("not a real command");
  await palette.getByText("No matching commands.").waitFor();
  if (await page.locator('[data-slot="button-tooltip"]').count()) {
    await page.keyboard.press("Escape");
    await page.locator('[data-slot="button-tooltip"]').waitFor({ state: "hidden" });
  }
  await page.keyboard.press("Escape");
  await palette.waitFor({ state: "hidden" });
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      "Shell overflow at " + width,
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = page.getByRole("navigation", { name: "Mobile navigation" });
  await mobile.getByRole("button", { name: "More" }).click();
  const more = page.getByRole("dialog", { name: "More destinations" });
  assert.equal(await more.evaluate((el) => Math.round(el.getBoundingClientRect().bottom)), 844);
  await more.getByRole("link", { name: "Journal", exact: true }).click();
  await page.getByRole("heading", { name: "Journal", level: 1 }).waitFor();
  await more.waitFor({ state: "hidden" });
  await page.goto(origin + "/?preview=shell#/player/admin");
  await page.getByRole("heading", { name: "Page not found", level: 1 }).waitFor();
  await page.goto(origin + "/?preview=shell-themes-disabled#/player/settings");
  await page.getByText("Theme editor is unavailable.").waitFor();
  await page.evaluate(() => localStorage.setItem("endless-codex.shell.v1", "{broken"));
  await page.reload();
  assert.equal(await page.getByLabel("Active workspace").inputValue(), "adventurer");
  await page.getByRole("status").filter({ hasText: "restored defaults" }).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(
    "PASS: player shell route isolation, workspace selection, sidebar persistence, command palette, shortcut conflict, theme integration and mobile navigation",
  );
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(origin + "/?preview=shell#/player/story");
  const dock = page.getByRole("region", { name: "Workspace layout manager", exact: true });
  await dock.waitFor();
  await page.getByRole("tab", { name: "Character sheet", exact: true }).click();
  await page.getByRole("tabpanel", { name: "Character sheet" }).waitFor();
  const splitter = dock.getByRole("separator", { name: "Resize split-main" });
  await splitter.focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await splitter.getAttribute("aria-valuenow"), "33");
  const group = dock.locator('[data-group="group-0"]');
  await group.getByRole("button", { name: "Arrange Character sheet" }).click();
  const arrange = page.getByRole("dialog", { name: "Arrange Character sheet" });
  await arrange.getByLabel("Dock position").selectOption("below");
  await arrange.getByRole("button", { name: "Apply docking" }).click();
  await arrange.waitFor({ state: "hidden" });
  assert.equal(await dock.locator(".dock-group[data-group]").count(), 5);
  await dock.getByRole("button", { name: "Arrange Character sheet" }).click();
  await arrange.getByRole("button", { name: "Float panel" }).click();
  await arrange.waitFor({ state: "hidden" });
  const floating = dock.getByRole("region", { name: "Floating Character sheet", exact: true });
  await floating.waitFor();
  await floating.getByRole("button", { name: "Minimize", exact: true }).click();
  await floating.getByRole("button", { name: "Restore", exact: true }).click();
  await floating.getByRole("button", { name: "Arrange Character sheet" }).click();
  await arrange.getByLabel("Destination group").selectOption("group-0");
  await arrange.getByLabel("Dock position").selectOption("tab");
  await arrange.getByRole("button", { name: "Apply docking" }).click();
  await arrange.waitFor({ state: "hidden" });
  assert.equal(await floating.count(), 0);
  await group.getByRole("button", { name: "Maximize Party management / Character sheet" }).click();
  assert.equal(await dock.locator(".dock-group[data-group]").count(), 1);
  await dock.getByRole("button", { name: "Restore all groups" }).click();
  assert.equal(await dock.locator(".dock-group[data-group]").count(), 4);
  // Drag a tab to a different group using the native drag/drop events.
  const source = group.getByRole("tab", { name: "Character sheet", exact: true });
  const target = dock
    .locator('[data-group="group-2"]')
    .getByRole("tab", { name: "Inventory", exact: true });
  await source.dragTo(target);
  await dock
    .locator('[data-group="group-2"]')
    .getByRole("tab", { name: "Character sheet", exact: true })
    .waitFor();
  await dock
    .locator('[data-group="group-2"]')
    .getByRole("button", { name: "Arrange Character sheet" })
    .click();
  await arrange.getByRole("button", { name: "Hide panel" }).click();
  await arrange.waitFor({ state: "hidden" });
  await dock.getByLabel("Hidden panels").selectOption("character");
  await dock.getByRole("button", { name: "Open panel", exact: true }).click();
  await group.getByRole("tab", { name: "Character sheet", exact: true }).waitFor();
  await dock.getByLabel("Layout name").fill("Browser docking test");
  await dock.getByRole("button", { name: "Rename", exact: true }).click();
  await dock.getByRole("button", { name: "Duplicate layout" }).click();
  await dock.getByLabel("Layout name").fill("Copied workspace");
  await dock.getByRole("button", { name: "Rename", exact: true }).click();
  await page.reload();
  await dock.waitFor();
  assert.equal(await dock.getByLabel("Layout name").inputValue(), "Copied workspace");
  const layoutDownloadPromise = page.waitForEvent("download");
  await dock.getByRole("button", { name: "Export layout" }).click();
  const layoutDownload = await layoutDownloadPromise;
  assert.equal(layoutDownload.suggestedFilename(), "endless-codex-layout.json");
  const layoutFile = await layoutDownload.path();
  assert.ok(layoutFile);
  await dock.locator('input[aria-label="Import layout file"]').setInputFiles(layoutFile);
  await dock.getByRole("status").filter({ hasText: "Layout imported." }).waitFor();
  assert.equal(await dock.getByLabel("Layout name").inputValue(), "Copied workspace");
  await dock.locator('input[aria-label="Import layout file"]').setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"name":"bad","layout":{"version":2}}'),
  });
  await dock.getByRole("status").filter({ hasText: "Layout import rejected." }).waitFor();
  await dock.getByRole("button", { name: "Delete layout", exact: true }).click();
  await dock.getByRole("button", { name: "Confirm delete layout" }).click();
  await dock.getByRole("status").filter({ hasText: "Layout deleted." }).waitFor();
  await page.getByRole("button", { name: "Open command palette" }).click();
  await palette.getByLabel("Search commands").fill("Open AI transparency panel");
  await palette.getByLabel("Search commands").press("Enter");
  await palette.waitFor({ state: "hidden" });
  await dock.getByRole("tab", { name: "AI transparency", exact: true }).waitFor();
  for (const width of [320, 390, 768, 1280, 1600]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      "Dock overflow at " + width,
    );
  }
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await dock.getByRole("separator").count(), 0);
  const savedDockBeforeFocus = await page.evaluate(() =>
    localStorage.getItem("endless-codex.docking.v1"),
  );
  await dock.getByRole("button", { name: "Focus one panel" }).click();
  const focused = dock.getByRole("region", { name: "Focused workspace panel" });
  await focused.waitFor();
  await focused.getByLabel("Focused panel", { exact: true }).selectOption("inventory");
  assert.equal(await dock.locator(".dock-tree").count(), 0);
  await page.setViewportSize({ width: 1600, height: 900 });
  await dock.locator(".dock-tree").waitFor();
  assert.equal(await focused.count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await focused.waitFor();
  await dock.getByRole("button", { name: "Show stacked panels" }).click();
  assert.equal(
    await page.evaluate(() => localStorage.getItem("endless-codex.docking.v1")),
    savedDockBeforeFocus,
  );
  await page.evaluate(() => localStorage.setItem("endless-codex.docking.v1", "{bad"));
  await page.reload();
  await dock.getByRole("status").filter({ hasText: "restored default" }).waitFor();
  await page.goto(origin + "/?preview=shell#/player/dashboard");
  assert.equal(await dock.count(), 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(
    "PASS: docking splits, keyboard resize, tabs, float/redock, drag/drop, hide/restore, named layout persistence, import/export, palette, mobile and recovery",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + "/?preview=shell#/player/dashboard");
  const commandButton = page.getByRole("button", { name: "Open command palette", exact: true });
  const hint = page.locator('[data-slot="button-tooltip"]');
  await commandButton.hover();
  await hint.filter({ hasText: "Search commands" }).waitFor();
  assert.equal(await hint.getAttribute("data-ui-surface"), "refined");
  assert.equal(await hint.getAttribute("data-personal-theme"), "");
  assert.equal(await page.getByRole("dialog").count(), 0);
  await page.keyboard.press("Escape");
  await hint.waitFor({ state: "hidden" });
  await page.mouse.move(1, 1);
  await commandButton.focus();
  await hint.filter({ hasText: "Search commands" }).waitFor();
  await commandButton.click();
  await palette.waitFor();
  await hint.waitFor({ state: "hidden" });
  if (await page.locator('[data-slot="button-tooltip"]').count()) {
    await page.keyboard.press("Escape");
    await page.locator('[data-slot="button-tooltip"]').waitFor({ state: "hidden" });
  }
  await page.keyboard.press("Escape");
  await palette.waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "Dashboard", level: 1 }).focus();
  await page.mouse.move(1, 1);
  await page.getByRole("button", { name: "Collapse sidebar" }).hover();
  await hint.filter({ hasText: "Collapse sidebar" }).waitFor();
  await page.mouse.move(1, 1, { steps: 12 });
  await page.mouse.move(5, 5);
  await hint.waitFor({ state: "hidden" });
  await page.goto(origin + "/?preview=shell#/player/story");
  await dock
    .getByRole("button", { name: /Arrange/ })
    .first()
    .hover();
  await hint.filter({ hasText: "Move, split, float or hide" }).waitFor();
  await page.mouse.move(1, 1, { steps: 12 });
  await page.mouse.move(5, 5);
  await hint.waitFor({ state: "hidden" });
  const touchContext = await browser.newContext({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 390, height: 844 },
  });
  try {
    const touchPage = await touchContext.newPage();
    await touchPage.goto(origin + "/?preview=shell");
    await touchPage.getByRole("button", { name: "Open command palette" }).tap();
    await touchPage.getByRole("dialog", { name: "Command palette" }).waitFor();
    assert.equal(await touchPage.locator('[data-slot="button-tooltip"]').count(), 0);
    await touchPage.getByRole("button", { name: "Close dialog" }).tap();
    await touchPage.setViewportSize({ width: 844, height: 390 });
    await touchPage
      .getByRole("navigation", { name: "Mobile navigation" })
      .getByRole("button", { name: "More" })
      .tap();
    const landscapeSheet = touchPage.getByRole("dialog", { name: "More destinations" });
    await landscapeSheet.waitFor();
    assert.ok(
      await landscapeSheet.evaluate(
        (el) =>
          el.getBoundingClientRect().top >= 0 &&
          el.getBoundingClientRect().bottom <= el.ownerDocument.defaultView.innerHeight + 1,
      ),
    );
    await landscapeSheet.getByRole("link", { name: "Story", exact: true }).tap();
  } finally {
    await touchContext.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(
    "PASS: themed hover tooltips, keyboard focus, Escape, pointer leave, dialog composition and touch",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + "/?preview=shell#/player/dashboard");
  const dashboard = page.getByTestId("fixed-dashboard");
  await dashboard.getByRole("heading", { name: "Welcome, Adventurer" }).waitFor();
  assert.equal(await dashboard.getByText("Not connected", { exact: true }).count(), 4);
  assert.equal(await dock.count(), 0);
  await dashboard.getByRole("button", { name: "Start onboarding" }).click();
  await dashboard.getByRole("heading", { name: "Welcome to Endless Codex" }).waitFor();
  await dashboard.getByRole("button", { name: "Next step" }).click();
  await dashboard.getByRole("heading", { name: "Make it your own" }).waitFor();
  await page.reload();
  await dashboard.getByRole("heading", { name: "Make it your own" }).waitFor();
  await dashboard.getByRole("button", { name: "Open appearance settings" }).click();
  await page.getByRole("heading", { name: "Settings", level: 1 }).waitFor();
  await page.getByRole("button", { name: "Resume onboarding" }).click();
  await dashboard.getByRole("heading", { name: "Make it your own" }).waitFor();
  await dashboard.getByRole("button", { name: "Next step" }).click();
  await dashboard.getByRole("button", { name: "Try command palette" }).click();
  await palette.waitFor();
  await page.keyboard.press("Escape");
  await palette.waitFor({ state: "hidden" });
  await dashboard.getByRole("button", { name: "Skip onboarding" }).click();
  assert.equal(await dashboard.getByRole("button", { name: "Next step" }).count(), 0);
  await page.reload();
  assert.equal(await dashboard.getByRole("button", { name: "Start onboarding" }).count(), 0);
  await dashboard.getByRole("link", { name: /Settings/ }).click();
  await page.getByRole("button", { name: "Resume onboarding" }).click();
  await dashboard.getByRole("heading", { name: "Find your way" }).waitFor();
  await dashboard.getByRole("button", { name: "Next step" }).click();
  await dashboard.getByRole("button", { name: "Explore workspace" }).click();
  await dock.waitFor();
  await page
    .getByRole("navigation", { name: "Player navigation", exact: true })
    .getByRole("link", { name: "Dashboard", exact: true })
    .click();
  await dashboard.getByRole("heading", { name: "Arrange your workspace" }).waitFor();
  for (let i = 0; i < 3; i++) await dashboard.getByRole("button", { name: "Next step" }).click();
  await dashboard.getByRole("button", { name: "Finish onboarding" }).click();
  await dashboard.getByText("Orientation complete.", { exact: false }).waitFor();
  await dashboard.getByRole("button", { name: "Hide dashboard tips" }).click();
  assert.equal(await dashboard.getByRole("complementary", { name: "Dashboard tip" }).count(), 0);
  await page.reload();
  assert.equal(await dashboard.getByRole("complementary", { name: "Dashboard tip" }).count(), 0);
  await dashboard.getByRole("link", { name: /Settings/ }).click();
  await page.getByLabel("Show contextual hints").check();
  await page.getByRole("button", { name: "Replay onboarding" }).click();
  await dashboard.getByRole("heading", { name: "Welcome to Endless Codex" }).waitFor();
  await dashboard.getByRole("complementary", { name: "Dashboard tip" }).waitFor();
  for (const width of [320, 390, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      "Dashboard overflow at " + width,
    );
  }
  await page.evaluate(() => localStorage.setItem("endless-codex.onboarding.v1", "{broken"));
  await page.reload();
  await dashboard.getByRole("button", { name: "Start onboarding" }).waitFor();
  await dashboard
    .getByText("Onboarding preferences could not be read; restored defaults.")
    .waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(
    "PASS: fixed dashboard honest unavailable states, optional onboarding, resume/skip/replay, real navigation, hints persistence, responsive layout and corruption recovery",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(origin + "/?preview=shell#/player/campaigns");
  const adventureNav = page.getByRole("navigation", { name: "Player navigation", exact: true });
  await page.getByRole("button", { name: "New campaign", exact: true }).click();
  const campaignWizard = page.getByRole("dialog", { name: "Campaign setup" });
  await campaignWizard.getByLabel("Campaign name").fill("Lantern campaign");
  await campaignWizard.getByLabel("Creation mode").selectOption("advanced");
  await campaignWizard.getByLabel("Game Master").selectOption("assisted");
  const coverPng = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 2;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#654a90";
    ctx.fillRect(0, 0, 2, 2);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await campaignWizard.getByLabel("Campaign cover (optional PNG)").setInputFiles({
    name: "cover.png",
    mimeType: "image/png",
    buffer: Buffer.from(coverPng, "base64"),
  });
  await campaignWizard.getByText("Local artwork preview ready.").waitFor();
  await page.setViewportSize({ width: 320, height: 844 });
  assert.ok(
    await campaignWizard.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    "Campaign dialog horizontal overflow",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await campaignWizard.getByRole("button", { name: "Next", exact: true }).click();
  await campaignWizard.getByLabel("Party control").selectOption("hybrid");
  await campaignWizard.getByLabel("World concept").fill("A valley of lanterns");
  await campaignWizard.getByRole("button", { name: "Next", exact: true }).click();
  await campaignWizard.getByRole("button", { name: "Create preview campaign" }).click();
  await page.getByRole("heading", { name: "Lantern campaign", exact: true }).waitFor();
  await page.getByRole("button", { name: "Edit campaign settings", exact: true }).click();
  const campaignEditor = page.getByRole("dialog", { name: "Edit campaign settings", exact: true });
  await campaignEditor.getByRole("button", { name: "Remove artwork" }).click();
  await campaignEditor.getByRole("button", { name: "Next", exact: true }).click();
  await campaignEditor.getByLabel("Story premise").fill("A journey beneath the stars");
  await campaignEditor.getByLabel("Difficulty preference").selectOption("challenging");
  await campaignEditor.getByLabel("horror boundary").selectOption("avoid");
  await campaignEditor.getByRole("button", { name: "Next", exact: true }).click();
  await campaignEditor.getByRole("button", { name: "Save campaign settings" }).click();
  await campaignEditor.waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "Lantern campaign", exact: true }).focus();
  await page.getByText("Campaign details", { exact: true }).click();
  await page.getByText("A journey beneath the stars", { exact: true }).waitFor();
  assert.equal(await page.getByRole("article").locator("img").count(), 0);
  await page.getByLabel("Filter Game Master").selectOption("human");
  await page.getByText("No matching records", { exact: true }).waitFor();
  await page.getByLabel("Filter Game Master").selectOption("");
  await adventureNav.getByRole("link", { name: "Characters", exact: true }).click();
  await page.getByRole("button", { name: "New character", exact: true }).click();
  const characterWizard = page.getByRole("dialog", { name: "Character setup" });
  await characterWizard.getByLabel("Character name").fill("Lantern traveler");
  await characterWizard.getByLabel("Guided example").selectOption("scholar");
  assert.equal(await characterWizard.getByLabel("Mind", { exact: true }).inputValue(), "14");
  await characterWizard.getByLabel("Character creation").selectOption("ai");
  assert.equal(
    await characterWizard.getByRole("button", { name: "Review character" }).isDisabled(),
    true,
  );
  await characterWizard.getByLabel("Character creation").selectOption("manual");
  await characterWizard.getByLabel("Mind", { exact: true }).fill("21");
  assert.equal(
    await characterWizard.getByRole("button", { name: "Review character" }).isDisabled(),
    true,
  );
  await characterWizard.getByLabel("Mind", { exact: true }).fill("15");
  await page.setViewportSize({ width: 320, height: 844 });
  assert.ok(
    await characterWizard.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    "Character dialog horizontal overflow",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await characterWizard.getByRole("button", { name: "Review character" }).click();
  await characterWizard.getByRole("button", { name: "Create preview character" }).click();
  await page.getByRole("heading", { name: "Lantern traveler", exact: true }).waitFor();
  await page.getByRole("button", { name: "View sheet" }).click();
  const sheet = page.getByRole("dialog", { name: "Lantern traveler" });
  await sheet.getByText("15", { exact: true }).waitFor();
  await sheet.getByRole("tab", { name: "skills", exact: true }).click();
  await sheet.getByText("Lore", { exact: true }).waitFor();
  const sheetDownloadPromise = page.waitForEvent("download");
  await sheet.getByRole("button", { name: "Export preview sheet" }).click();
  const sheetDownload = await sheetDownloadPromise;
  assert.equal(sheetDownload.suggestedFilename(), "endless-codex-character-preview.json");
  await sheet.getByRole("button", { name: "Close dialog", exact: true }).click();
  await page.getByRole("button", { name: "Edit character", exact: true }).click();
  const characterEditor = page.getByRole("dialog", { name: "Edit character", exact: true });
  assert.equal(await characterEditor.getByLabel("Campaign", { exact: true }).isDisabled(), true);
  await characterEditor.getByLabel("Lore", { exact: true }).fill("7");
  await characterEditor.getByText("Additional sheet sections", { exact: true }).click();
  await characterEditor
    .getByLabel("Relationships", { exact: true })
    .fill("A trusted traveling companion");
  await characterEditor.getByRole("button", { name: "Review character" }).click();
  await characterEditor.getByRole("button", { name: "Save character changes" }).click();
  await characterEditor.waitFor({ state: "hidden" });
  await page.getByRole("heading", { name: "Lantern traveler", exact: true }).focus();
  await page.getByRole("button", { name: "View sheet" }).click();
  await sheet.getByRole("tab", { name: "relationships", exact: true }).click();
  await sheet.getByText("A trusted traveling companion", { exact: true }).waitFor();
  await sheet.getByRole("tab", { name: "skills", exact: true }).click();
  await sheet.getByText("7", { exact: true }).waitFor();
  await sheet.getByRole("button", { name: "Close dialog", exact: true }).click();

  await adventureNav.getByRole("link", { name: "Story", exact: true }).click();
  await page.getByLabel("Active preview campaign").selectOption({ label: "Lantern campaign" });
  await page.getByRole("button", { name: "Open command palette" }).click();
  await palette.getByLabel("Search commands").fill("Open dice roller panel");
  await palette.getByLabel("Search commands").press("Enter");
  await palette.waitFor({ state: "hidden" });
  await page.getByLabel("Dice appearance").selectOption("visual");
  await page.getByLabel("Dice material").selectOption("glass");
  await page.getByLabel("Dice sides").selectOption("20");
  await page.getByRole("button", { name: "Roll preview dice" }).click();
  await page.getByText(/Total: [0-9]+/).waitFor();
  assert.equal(await page.locator('svg[data-die-sides="20"] polygon').count(), 20);
  // Inventory is shared by the scoped workspace and route.
  await adventureNav.getByRole("link", { name: "Inventory", exact: true }).click();
  const exampleItem = page.getByLabel("Example item");
  // Native select popup keyboard behavior differs across Chromium platforms. The
  // earlier radio/keyboard checks cover keyboard navigation; here verify the actual
  // controlled item selector and stack workflow with deterministic value selection.
  for (const value of ["lantern", "cloak"]) {
    await exampleItem.selectOption(value);
    await page.waitForFunction((expected) => {
      const select = Array.from(document.querySelectorAll("select")).find((element) =>
        Array.from(element.options).some((option) => option.value === "ration"),
      );
      return select?.value === expected;
    }, value);
    assert.equal(await exampleItem.inputValue(), value);
  }
  const quantity = page.getByLabel("Stack quantity");
  await quantity.fill("4");
  await quantity.blur();
  await exampleItem.selectOption("ration");
  await page.waitForFunction(() => {
    const select = Array.from(document.querySelectorAll("select")).find(
      (element) =>
        element.options.namedItem("ration") ||
        Array.from(element.options).some((option) => option.value === "ration"),
    );
    return select?.value === "ration";
  });
  assert.equal(await quantity.inputValue(), "4");
  await page.getByRole("button", { name: "Add example item" }).click();
  await page.getByText("Preview inventory updated.", { exact: true }).waitFor();

  try {
    await page.getByRole("button", { name: /Trail ration\s*×\s*4/ }).click();
  } catch (error) {
    console.error("Inventory failure state:", await page.locator("main").innerText());
    throw error;
  }
  await page.getByRole("button", { name: "Split stack" }).click();
  await page.getByRole("button", { name: /Trail ration\s*×\s*3/ }).waitFor();
  await page.getByLabel("Move destination").selectOption("party");
  await page.getByRole("button", { name: "Move stack" }).click();
  await page.getByRole("button", { name: /Trail ration\s*×\s*3\s*·\s*party/ }).waitFor();
  await adventureNav.getByRole("link", { name: "Story", exact: true }).click();
  async function openGameplayPanel(label) {
    await page.getByRole("button", { name: "Open command palette" }).click();
    await palette.getByLabel("Search commands").fill("Open " + label + " panel");
    await palette.getByLabel("Search commands").press("Enter");
    await palette.waitFor({ state: "hidden" });
  }
  await openGameplayPanel("Narrative");
  await page.getByLabel("Current actor").selectOption({ label: "Lantern traveler" });
  await page.getByLabel("Text style").selectOption("bold");
  await page
    .getByRole("textbox", { name: "Action draft", exact: true })
    .fill("Inspect the lantern");
  await page.getByLabel("Insert reference").selectOption("lantern");
  await page.getByRole("button", { name: "Add reference", exact: true }).click();
  await page.getByRole("button", { name: "Record preview action" }).click();
  await page.getByText("Action recorded in local preview only.", { exact: true }).waitFor();
  await openGameplayPanel("Tactical combat");
  await page.getByLabel("Combat presentation").selectOption("hybrid");
  await page.getByRole("button", { name: "Initialize preview encounter" }).click();
  await page.getByText(/Round 1 · Current turn: Lantern traveler/).waitFor();
  await page.getByRole("button", { name: "Example square 4", exact: true }).click();
  await page.getByRole("button", { name: "Place current preview token" }).click();
  await page.getByRole("button", { name: "Record combat intent" }).click();
  await page.getByRole("button", { name: "Advance preview turn" }).click();
  await page.getByText(/Current turn: Training marker/).waitFor();

  await adventureNav.getByRole("link", { name: "Journal", exact: true }).click();
  await page.getByText("Preview dice", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Bookmark entry", exact: true }).first().click();
  await page.getByRole("checkbox", { name: "Bookmarked only" }).check();
  assert.equal(await page.getByRole("button", { name: "Remove bookmark" }).count(), 1);
  await page.getByRole("checkbox", { name: "Bookmarked only" }).uncheck();
  await page.getByRole("tab", { name: "summary", exact: true }).click();
  await page.getByLabel("Manual campaign summary").fill("A preview summary");
  await page.getByRole("tab", { name: "quests", exact: true }).click();
  await page.getByLabel("Quest title").fill("Find the gate");
  await page.getByRole("button", { name: "Add preview quest" }).click();
  await page.getByLabel("Find the gate status").selectOption("completed");
  await page.getByRole("tab", { name: "notes", exact: true }).click();
  await page.getByLabel("Temporary note").fill("Keep the lantern lit");
  await page.getByRole("button", { name: "Add preview note" }).click();
  await page.getByText("Keep the lantern lit", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "timeline", exact: true }).click();
  await page.getByText("Preview dice", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "transcript", exact: true }).click();
  const historyDownloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export preview history" }).click();
  assert.equal(
    (await historyDownloadPromise).suggestedFilename(),
    "endless-codex-history-preview.json",
  );

  await adventureNav.getByRole("link", { name: "Story", exact: true }).click();
  await page.getByLabel("Active preview campaign").selectOption("");
  await adventureNav.getByRole("link", { name: "Journal", exact: true }).click();
  assert.equal(await page.getByText("Preview dice", { exact: true }).count(), 0);
  await page.getByRole("tab", { name: "summary", exact: true }).click();
  assert.equal(await page.getByLabel("Manual campaign summary").inputValue(), "");
  await adventureNav.getByRole("link", { name: "Inventory", exact: true }).click();
  await page.getByText("No matching example stacks.", { exact: true }).waitFor();
  console.log(
    "PASS: 3D dice geometry, inventory split/move, rich action, encounter turns, five history tools and campaign isolation",
  );

  await adventureNav.getByRole("link", { name: "Campaigns", exact: true }).click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await page.getByRole("button", { name: "Confirm change" }).click();
  await page.getByLabel("Archive filter").selectOption("archived");
  await page.getByRole("button", { name: "Restore", exact: true }).click();
  await page.getByRole("button", { name: "Confirm change" }).click();
  await page.getByLabel("Archive filter").selectOption("active");
  await page.getByRole("heading", { name: "Lantern campaign", exact: true }).waitFor();
  await page.reload();
  await page.getByText("No preview campaigns", { exact: true }).waitFor();
  await page.goto(origin + "/?preview=shell-flags-disabled#/player/campaigns");
  assert.equal(
    await page.getByRole("button", { name: "New campaign", exact: true }).isDisabled(),
    true,
  );
  console.log(
    "PASS: campaign and character wizards, AI gate, sheet, campaign-scoped dice history, archive/restore and ephemeral state",
  );
  await page.goto(origin + "/?preview=shell-entry-disabled");
  await page
    .getByRole("heading", { name: "Player application shell is disabled in this preview." })
    .waitFor();
  await page.goto(origin + "/?preview=shell-dice-only#/player/story");
  await page
    .getByText("Dockable workspaces are disabled in this preview.", { exact: true })
    .waitFor();
  const disabledGameplay = page.getByText("Narrative gameplay is disabled in this preview.", {
    exact: true,
  });
  await disabledGameplay.first().waitFor();
  assert.equal(await disabledGameplay.count(), 2);
  assert.equal(await page.getByLabel("Action draft").count(), 0);
  assert.equal(await page.getByLabel("Party control mode").count(), 0);
  await page.getByText("Combat is disabled in this preview.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Roll preview dice" }).click();
  await page.getByText(/Total: [0-9]+/).waitFor();
  assert.equal(await page.getByLabel("Dice appearance").count(), 0);
  await page
    .getByText("3D dice presentation is disabled in this preview. Instant rolls remain available.")
    .waitFor();
  await page.goto(origin + "/?preview=shell-flags-disabled#/player/settings");
  await page.getByLabel("Search settings").fill("volume");
  await page.getByText("Game audio is disabled in this preview.", { exact: true }).waitFor();
  assert.equal(await page.getByLabel("Narration rate").count(), 0);
  assert.equal(await page.getByLabel("Voice input preference").count(), 0);
  await page.getByLabel("Search settings").fill("reading width");
  await page.getByRole("region", { name: "Accessibility", exact: true }).waitFor();
  console.log(
    "PASS: shell entry, independent instant dice, disabled optional settings and retained accessibility",
  );
  await page.goto(origin + "/?preview=shell#/player/settings");
  await page.getByLabel("Search settings").fill("volume");
  await page.getByRole("region", { name: "Audio", exact: true }).waitFor();
  assert.equal(await page.getByRole("region", { name: "General", exact: true }).count(), 0);
  await page.getByLabel("Search settings").fill("direction");
  await page.getByLabel("Reading direction").selectOption("rtl");
  assert.equal(await page.getByTestId("player-shell").getAttribute("dir"), "rtl");
  await page.reload();
  assert.equal(await page.getByTestId("player-shell").getAttribute("dir"), "rtl");
  await page.getByLabel("Reading direction").selectOption("ltr");
  await page.getByLabel("Search settings").fill("media");
  await page.getByLabel("Media preset").selectOption("cinematic");
  assert.equal(await page.getByRole("checkbox", { name: "images", exact: true }).isChecked(), true);
  await page.getByLabel("Media preset").selectOption("text");
  await page.getByLabel("Search settings").fill("reading width");
  const accessibilitySection = page.getByRole("region", { name: "Accessibility", exact: true });
  await accessibilitySection.getByRole("button", { name: "Low stimulation", exact: true }).click();
  const playerSurface = page.getByTestId("player-shell");
  assert.equal(await playerSurface.getAttribute("data-ui-motion"), "reduced");
  await accessibilitySection.getByLabel("Narrative reading width").selectOption("narrow");
  await accessibilitySection.getByLabel("Narrative spacing").selectOption("relaxed");
  assert.equal(await playerSurface.getAttribute("data-reading-width"), "narrow");
  await page.reload();
  assert.equal(await playerSurface.getAttribute("data-reading-width"), "narrow");
  assert.equal(await playerSurface.getAttribute("data-ui-motion"), "reduced");
  await page.getByLabel("Search settings").fill("reading width");
  await accessibilitySection.getByRole("button", { name: "Default accessibility" }).click();
  await page.getByLabel("Search settings").fill("volume");
  const audio = page.getByRole("region", { name: "Audio", exact: true });
  await audio.getByRole("checkbox", { name: /Mute master/ }).uncheck();
  await audio.getByRole("checkbox", { name: /Mute music/ }).check();
  assert.equal(await audio.getByRole("checkbox", { name: /Mute music/ }).isChecked(), true);
  await page.getByLabel("Search settings").fill("resource request");
  await page.getByRole("button", { name: "Start fixture request" }).click();
  await page.getByRole("button", { name: "Simulate success" }).click();
  await page.getByText("Last fixture data: Example response", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Start fixture request" }).click();
  await page.getByRole("button", { name: "Simulate failure" }).click();
  await page.getByText("Fixture request failed. Retry available.").waitFor();
  await page.getByRole("button", { name: "Retry fixture" }).click();
  await page.getByRole("button", { name: "Cancel fixture request" }).click();
  await page.getByText("Fixture request cancelled.").waitFor();
  await page.getByText("Last fixture data: Example response", { exact: true }).waitFor();
  await page.getByLabel("Search settings").fill("content boundaries");
  await page.getByLabel("Custom content boundaries").fill("Prefer non-graphic descriptions.");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "Settings mobile overflow",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log(
    "PASS: accessibility presets and reading preferences, mute, content defaults, typed resource lifecycle and settings reflow",
  );

  await page.goto(origin + "/?preview=account");
  await page.getByRole("tab", { name: "plans", exact: true }).click();
  await page.getByText("$9.99/mo USD", { exact: true }).waitFor();
  await page.getByRole("tab", { name: "identity", exact: true }).click();
  assert.equal(
    await page.getByRole("button", { name: "Discord · unavailable" }).isDisabled(),
    true,
  );
  await page.getByLabel("Authentication view").selectOption("register");
  await page.getByText(/minimum age 16/).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Continue (unavailable)" }).isDisabled(),
    true,
  );
  await page.getByLabel("Authentication view").selectOption("recover");
  await page.getByText(/No recovery messages are sent/).waitFor();
  await page.getByRole("tab", { name: "plans", exact: true }).click();
  await page.getByText("Save $19.89 per year versus monthly.").waitFor();
  assert.equal(await page.getByRole("button", { name: "Cancel subscription" }).isDisabled(), true);
  await page.getByRole("tab", { name: "usage", exact: true }).click();
  await page.getByRole("heading", { name: "Daily AI allowance" }).waitFor();
  await page.getByRole("heading", { name: "Monthly AI allowance" }).waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Purchase AI credits (unavailable)" }).isDisabled(),
    true,
  );
  await page.getByRole("tab", { name: "profile", exact: true }).click();
  const publicView = page.getByRole("region", { name: "Public profile simulation" });
  await page.getByRole("checkbox", { name: "Show achievements", exact: true }).check();
  await publicView.getByText("Profile is private in this simulation.").waitFor();
  assert.equal(await publicView.getByText("Achievements · no connected data").count(), 0);
  await page.getByRole("checkbox", { name: "Simulate a public profile" }).check();
  await publicView.getByText("Achievements · no connected data").waitFor();
  assert.equal(await publicView.getByText("Campaign showcase · no connected data").count(), 0);
  await page.getByRole("button", { name: "Reset profile preview" }).click();
  assert.equal(
    await page.getByRole("checkbox", { name: "Show achievements", exact: true }).isChecked(),
    false,
  );
  assert.equal(
    await page.getByRole("button", { name: "Publish profile (unavailable)" }).isDisabled(),
    true,
  );
  await page.getByRole("tab", { name: "rewards", exact: true }).click();
  await page.getByLabel("Reward category").selectOption("Cosmetics");
  await page.getByText("Dice skins and animations · catalog unavailable").waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Buy cosmetic directly" }).isDisabled(),
    true,
  );
  await page.getByLabel("Reward category").selectOption("Seasonal rewards");
  await page.getByText(/Free seasonal events for every tier/).waitFor();
  await page.getByRole("tab", { name: "security", exact: true }).click();
  assert.equal(await page.getByRole("button", { name: "Delete account" }).isDisabled(), true);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const name of ["identity", "plans", "usage", "profile", "rewards", "security"]) {
    await page.getByRole("tab", { name, exact: true }).click();
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      "Account mobile overflow: " + name,
    );
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  console.log(
    "PASS: account plan and usage boundaries, profile privacy, rewards, security and narrow layout",
  );
  for (const fixture of ["account-flags-disabled", "account-profile-only"]) {
    await page.goto(origin + "/?preview=" + fixture);
    await page.getByLabel("Authentication view").selectOption("register");
    await page.getByText("Account registration is disabled in this preview.").waitFor();
    await page.getByRole("tab", { name: "plans", exact: true }).click();
    await page.getByText("Subscriptions and billing is disabled in this preview.").waitFor();
    assert.equal(await page.getByRole("button", { name: "Cancel subscription" }).count(), 0);
    await page.getByRole("tab", { name: "usage", exact: true }).click();
    await page.getByText("Purchased AI credits is disabled in this preview.").waitFor();
    await page.getByText("Cosmetics is disabled in this preview.").waitFor();
    assert.equal(
      await page.getByRole("button", { name: "Purchase AI credits (unavailable)" }).count(),
      0,
    );
    assert.equal(
      await page.getByRole("button", { name: "Purchase cosmetic currency (unavailable)" }).count(),
      0,
    );
    await page.getByRole("tab", { name: "rewards", exact: true }).click();
    await page.getByLabel("Reward category").selectOption("Cosmetics");
    await page.getByText("Cosmetics is disabled in this preview.").waitFor();
    assert.equal(await page.getByRole("button", { name: "Buy cosmetic directly" }).count(), 0);
    await page.getByRole("tab", { name: "profile", exact: true }).click();
    if (fixture === "account-profile-only") {
      await page.getByRole("checkbox", { name: "Simulate a public profile" }).check();
      assert.equal(
        await page.getByRole("button", { name: "Publish profile (unavailable)" }).isDisabled(),
        true,
      );
    } else {
      await page.getByText("Public profiles is disabled in this preview.").waitFor();
      assert.equal(
        await page.getByRole("checkbox", { name: "Simulate a public profile" }).count(),
        0,
      );
    }
  }
  console.log(
    "PASS: independent account release flags, fail-closed defaults and unavailable service boundaries",
  );
  await page.goto(origin + "/?preview=admin");
  await page
    .getByText("This selector is a role reference only. It grants no permission.", { exact: true })
    .waitFor();
  await page
    .getByRole("navigation", { name: "Administration sections" })
    .getByRole("button", { name: "Feature flags", exact: true })
    .click();
  await page.getByRole("switch", { name: "Subscriptions and billing", exact: true }).waitFor();
  await page.getByRole("button", { name: "Switch to light mode" }).click();
  const adminNav = page.getByRole("navigation", { name: "Administration sections" });
  await adminNav.getByRole("button", { name: "Users", exact: true }).click();
  await page.getByText("Local requirements only · 5 matching entries").waitFor();
  assert.equal(
    await page
      .getByRole("button", { name: "Execute privileged operation (unavailable)" })
      .isDisabled(),
    true,
  );
  await page
    .getByRole("navigation", { name: "Capability requirement pages" })
    .getByRole("button", { name: "Next" })
    .click();
  await page.getByText("Page 2 of 2", { exact: true }).waitFor();
  await page.getByLabel("Filter capability requirements").fill("Account search");
  await page.getByRole("cell", { name: "Account search", exact: true }).waitFor();
  assert.equal(
    await page.getByRole("table", { name: "Capability requirements" }).getByRole("row").count(),
    2,
  );
  await page.getByLabel("Requirement status").selectOption("Review required");
  await page.getByText("No matching requirements.", { exact: true }).waitFor();
  await adminNav.getByRole("button", { name: "Overview", exact: true }).click();
  await page.getByLabel("Fixed role reference").selectOption("administrator");
  assert.equal(await page.getByLabel("Fixed role reference").inputValue(), "administrator");
  await page
    .getByText("This selector is a role reference only. It grants no permission.", { exact: true })
    .waitFor();
  await page.getByRole("button", { name: "Clear preview read cache" }).click();
  await page.getByText("Preview read cache cleared. New simulated session scope.").waitFor();
  await adminNav.getByRole("button", { name: "Feature flags", exact: true }).click();
  await page.getByLabel("Filter feature flags").fill("adminUsers");
  const adminUsers = page.getByRole("switch", { name: "Admin user management", exact: true });
  assert.equal(await adminUsers.getAttribute("aria-checked"), "true");
  await adminUsers.click();
  await page.getByLabel("Reason for change").fill("Test independent admin release");
  await page.getByRole("button", { name: "Confirm preview change" }).click();
  await adminNav.getByRole("button", { name: "Users · Off", exact: true }).click();
  await page.getByText("This administration module is disabled by its release flag.").waitFor();
  assert.equal(await page.getByRole("table", { name: "Capability requirements" }).count(), 0);
  await adminNav.getByRole("button", { name: "Billing", exact: true }).click();
  await page.getByText("Local requirements only · 5 matching entries").waitFor();
  await adminNav.getByRole("button", { name: "Audit history", exact: true }).click();
  await page.getByRole("cell", { name: "Test independent admin release", exact: true }).waitFor();
  await adminNav.getByRole("button", { name: "Feature flags", exact: true }).click();
  assert.equal(
    await page
      .getByRole("switch", { name: "Admin user management", exact: true })
      .getAttribute("aria-checked"),
    "false",
  );
  await page.setViewportSize({ width: 320, height: 900 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.goto(origin + "/?preview=admin-minimal");
  await page.getByRole("button", { name: "Users · Off", exact: true }).click();
  await page.getByText("This administration module is disabled by its release flag.").waitFor();
  await page.getByRole("button", { name: "Feature flags", exact: true }).click();
  await page.getByRole("switch", { name: "Admin user management", exact: true }).waitFor();
  await page.goto(origin + "/?preview=admin-disabled");
  await page
    .getByRole("heading", { name: "Administration console is disabled in this preview." })
    .waitFor();
  console.log(
    "PASS: admin independent release gates, persistent simulation, audit, scoped read cache controls, filters, pagination and deny-by-default role reference",
  );
  await page.goto(origin + "/?preview=support-bug-only");
  await page.getByRole("heading", { name: "Search help topics" }).waitFor();
  const requestType = page.getByLabel("Request type");
  assert.equal(await requestType.locator("option").count(), 1);
  assert.equal(await requestType.inputValue(), "bug");
  await page.getByLabel("Example subject").fill("Fixture bug");
  await page.getByLabel("Example description").fill("Example inventory issue");
  await page.getByLabel("Steps to reproduce").fill("Open inventory");
  await page.getByLabel("Expected behavior").fill("Item appears");
  await page.getByLabel("Actual behavior").fill("Item absent");
  assert.equal(await page.getByRole("button", { name: "Review local draft" }).isDisabled(), true);
  await page.getByRole("checkbox", { name: /I understand this feedback/ }).check();
  await page.getByRole("button", { name: "Review local draft" }).click();
  await page.getByText("Local draft ready for review. Nothing sent.").waitFor();
  assert.equal(
    await page.getByRole("button", { name: "Create GitHub issue (unavailable)" }).isDisabled(),
    true,
  );
  await page.reload();
  assert.equal(await page.getByLabel("Example subject").inputValue(), "");
  await page.goto(origin + "/?preview=support");
  await page.getByLabel("Request type").selectOption("feature");
  assert.equal(await page.getByLabel("Steps to reproduce").count(), 0);
  await page.getByLabel("Request type").selectOption("ticket");
  assert.equal(await page.getByRole("checkbox", { name: /I understand this feedback/ }).count(), 0);
  await page.getByLabel("Include example diagnostics (optional)").check();
  await page.getByText("development fixture", { exact: true }).waitFor();
  await page.getByLabel("Example subject").fill("Private fixture");
  await page.getByLabel("Example description").fill("Private fixture text");
  await page.getByLabel("Request type").selectOption("feature");
  assert.equal(await page.getByLabel("Example subject").inputValue(), "");
  assert.equal(await page.getByLabel("Example description").inputValue(), "");
  assert.equal(await page.getByLabel("Include example diagnostics (optional)").count(), 0);
  await page.goto(origin + "/?preview=support-disabled");
  await page.getByText("Support request drafts are disabled in this preview.").waitFor();
  await page.getByRole("textbox", { name: "Search help", exact: true }).fill("discord");
  await page.getByText("Community and feedback", { exact: true }).waitFor();
  console.log(
    "PASS: independent support flags, consent, bug report reproduction, no submission, private diagnostics and public help",
  );
  await page.goto(origin + "/?preview=demo");
  await page.getByLabel("Choose preset character").selectOption("Archive scout");
  await page.getByRole("button", { name: "Blank map", exact: true }).click();
  await page.getByText("Examining Blank map. Example item only.").waitFor();
  await page.getByRole("button", { name: "Advance example encounter" }).click();
  await page.getByRole("button", { name: "Advance example encounter" }).click();
  await page.getByText("The sentinel steps aside. Example encounter complete.").waitFor();
  await page.getByRole("button", { name: "Demo light appearance" }).click();
  await page.getByLabel("Demo panel layout").selectOption("stacked");
  await page.getByRole("button", { name: "Roll example d20" }).click();
  await page.getByText(/Example roll: [0-9]+/).waitFor();
  await page.getByRole("button", { name: "Inspect the arch" }).click();
  await page.getByRole("button", { name: "Enter the courtyard" }).click();
  await page.getByText("Scripted adventure complete.").waitFor();
  await page.getByRole("button", { name: "Restart demo" }).click();
  await page.getByRole("button", { name: "Ring the bell" }).waitFor();
  assert.equal(await page.getByLabel("Choose preset character").inputValue(), "Lantern traveler");
  assert.equal(await page.getByText(/Example roll:/).count(), 0);
  await page.goto(origin + "/?preview=demo-minimal");
  await page.getByRole("button", { name: "Ring the bell" }).click();
  await page.getByRole("button", { name: "Enter the courtyard" }).click();
  await page.getByText("Scripted adventure complete.").waitFor();
  assert.equal(await page.getByRole("button", { name: "Roll example d20" }).count(), 0);
  assert.equal(await page.getByLabel("Choose preset character").count(), 0);
  assert.equal(await page.getByLabel("Demo panel layout").count(), 0);
  assert.equal(await page.getByRole("heading", { name: "Example encounter" }).count(), 0);
  await page.goto(origin + "/?preview=demo-disabled");
  await page.getByText("Demo is unavailable.").waitFor();
  await page.goto(origin + "/?preview=startup-slow");
  await page.getByRole("button", { name: "Skip animation" }).click();
  assert.equal(await page.locator(".startup-orbit").getAttribute("data-animated"), "false");
  await page.getByRole("alert").filter({ hasText: "could not initialize" }).waitFor();
  await page.goto(origin + "/?preview=startup-static");
  await page.getByRole("status").filter({ hasText: "Loading the application" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Skip animation" }).count(), 0);
  await page.getByRole("alert").filter({ hasText: "could not initialize" }).waitFor();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(origin + "/?preview=startup-slow");
  await page.getByRole("status").filter({ hasText: "Loading the application" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Skip animation" }).count(), 0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto(origin + "/?preview=startup");
  await page.getByRole("alert").filter({ hasText: "could not initialize" }).waitFor();
  await page.getByRole("button", { name: "Retry initialization" }).click();
  await page.getByRole("heading", { name: "Startup ready" }).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  console.log(
    "PASS: settings search, RTL persistence, media presets, account isolation, administration, scripted demo and startup retry",
  );
  await context.close();
} finally {
  await browser?.close();
  await server.close();
}
