import { expect, test } from "@playwright/test";
import { authenticate, mockApi } from "./fixtures";
import {
  defaultAppearance,
  contrastRatio,
} from "../src/fsd/shared/lib/appearance";
import { exportTheme, importTheme } from "../src/fsd/shared/lib/theme-codec";

const code =
  'codex-theme-v1:{"codeThemeId":"linear","theme":{"accent":"#606acc","accentSource":"custom","contrast":60,"fonts":{"code":null,"ui":"Inter"},"ink":"#e3e4e6","opaqueWindows":true,"semanticColors":{"diffAdded":"#69c967","diffRemoved":"#ff7e78","skill":"#c2a1ff"},"surface":"#0f0f11"},"variant":"dark"}';

test("theme codes preserve supported settings and reject invalid colors and versions", () => {
  const imported = importTheme(code, defaultAppearance);
  expect(imported.variant).toBe("dark");
  expect(imported.appearance.dark).toMatchObject({
    preset: "Linear",
    accent: "#606acc",
    foreground: "#e3e4e6",
    fonts: { ui: "Inter", code: null },
    opaqueWindows: true,
    semanticColors: { skill: "#c2a1ff" },
  });
  const appearance = {
    ...imported.appearance,
    uiSize: 18,
    codeSize: 16,
    contrast: 0,
    diff: "markers" as const,
  };
  expect(
    importTheme(exportTheme(appearance, "dark"), defaultAppearance).appearance,
  ).toEqual(appearance);
  expect(() =>
    importTheme(
      code.replace("#606acc", "url(javascript:alert(1))"),
      defaultAppearance,
    ),
  ).toThrow();
  expect(() =>
    importTheme(code.replace("theme-v1", "theme-v2"), defaultAppearance),
  ).toThrow();
  expect(() => importTheme("{}", defaultAppearance)).toThrow();
});

test.beforeEach(async ({ page }) => {
  await authenticate(page);
  await mockApi(page, async (route, path) => {
    if (path !== "/chat/workspace") return false;
    await route.fulfill({
      json: {
        conversations: [],
        projects: [],
        preferences: { timezone: "UTC", timezoneInitialized: true },
        capabilities: {},
      },
    });
    return true;
  });
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("appearance-fixture-ready")) {
      localStorage.setItem("theme", "dark");
      sessionStorage.setItem("appearance-fixture-ready", "true");
    }
  });
});

test("appearance controls collapse, reset all settings and use inline switches", async ({
  page,
}, info) => {
  await page.goto("/profile#appearance");
  const additional = page.getByRole("button", {
    name: "Additionally",
    exact: true,
  });
  await expect(additional).toHaveAttribute("aria-expanded", "false");
  await expect(
    page.getByLabel("Interface font size", { exact: true }),
  ).not.toBeVisible();
  await expect(page.locator("kbd")).toHaveCount(0);
  await additional.click();
  await page.getByLabel("Interface font size", { exact: true }).fill("18");
  const diff = page.getByRole("radiogroup", {
    name: "Code difference markers",
  });
  await diff.getByRole("radio", { name: "+/−", exact: true }).click();
  await expect(
    diff.getByRole("radio", { name: "+/−", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  const reset = page.getByRole("button", {
    name: "Reset to default settings",
    exact: true,
  });
  await expect(reset).toBeVisible();
  await page
    .getByRole("combobox", { name: "Theme preset", exact: true })
    .click();
  await page.getByRole("option", { name: "Linear", exact: true }).click();
  await reset.click();
  await expect(
    page.getByLabel("Interface font size", { exact: true }),
  ).toHaveValue("14");
  await expect(
    diff.getByRole("radio", { name: "Color", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(reset).not.toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "Theme preset", exact: true }),
  ).toContainText("Genyxo");
  await page.screenshot({
    path: info.outputPath("additional-dark.png"),
    fullPage: true,
  });
});

test("theme import validates pasted codes, supports Escape, copy and expiring toast", async ({
  page,
  context,
}, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/profile#appearance");
  const trigger = page.getByRole("button", {
    name: "Import theme",
    exact: true,
  });
  await trigger.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Import theme");
  await trigger.click();
  let dialog = page.getByRole("dialog", { name: "Import theme", exact: true });
  await dialog.getByLabel("Theme code").fill("invalid");
  await dialog
    .getByRole("button", { name: "Import theme", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  dialog = page.getByRole("dialog", { name: "Import theme", exact: true });
  await dialog.getByLabel("Theme code").fill(code);
  await page.screenshot({
    path: info.outputPath("theme-import.png"),
    fullPage: true,
  });
  await dialog
    .getByRole("button", { name: "Import theme", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement)
          .getPropertyValue("--gx-accent")
          .trim(),
      ),
    )
    .toBe("#606acc");
  const copied = page.getByRole("button", { name: "Copy theme", exact: true });
  await copied.click();
  await expect(page.getByRole("status")).toContainText("Theme copied");
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(
    importTheme(clipboard, defaultAppearance).appearance.dark.semanticColors
      ?.diffAdded,
  ).toBe("#69c967");
  await expect(page.getByRole("status")).toHaveCount(0, { timeout: 4500 });
  await copied.click();
  await page
    .getByRole("status")
    .getByRole("button", { name: "Dismiss", exact: true })
    .click();
  await expect(page.getByRole("status")).toHaveCount(0);
});

test("sidebar collapse persists, search reopens it and theme transitions keep light contrast", async ({
  page,
}, info) => {
  await page.goto("/profile#appearance");
  const sidebar = page.getByRole("complementary", {
    name: "Settings navigation",
    exact: true,
  });
  await sidebar.hover();
  await page
    .getByRole("button", { name: "Collapse sidebar", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Expand sidebar", exact: true }),
  ).toBeVisible();
  await expect(
    sidebar.getByRole("link", { name: "Appearance", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("searchbox", { name: "Search settings", exact: true }),
  ).not.toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Expand sidebar", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: info.outputPath("sidebar-rail.png"),
    fullPage: true,
  });
  await page.keyboard.press("Control+k");
  await expect(
    page.getByRole("searchbox", { name: "Search settings", exact: true }),
  ).toBeFocused();
  await page.evaluate(() => {
    const root = document.documentElement;
    const animate = root.animate.bind(root);
    root.animate = (frames, options) => {
      if (
        typeof options === "object" &&
        options.pseudoElement === "::view-transition-new(root)"
      )
        Reflect.set(window, "__themeReveal", { frames, options });
      return animate(frames, options);
    };
  });
  await page.getByRole("radio", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect
    .poll(() => page.evaluate(() => Reflect.get(window, "__themeReveal")))
    .toMatchObject({
      options: { pseudoElement: "::view-transition-new(root)", duration: 440 },
    });
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-gx-theme-transition",
    "true",
  );
  const colors = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return ["--gx-bg", "--gx-text", "--gx-muted"].map((key) =>
      style.getPropertyValue(key).trim(),
    );
  });
  expect(contrastRatio(colors[0], colors[1])).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(colors[0], colors[2])).toBeGreaterThanOrEqual(4.5);
  await page.screenshot({
    path: info.outputPath("appearance-light.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Additionally", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await page
    .locator("#additional-appearance")
    .evaluate((element) =>
      Promise.all(
        element
          .getAnimations()
          .map((animation) => animation.finished.catch(() => undefined)),
      ),
    );
  await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({
    path: info.outputPath("additional-mobile.png"),
    fullPage: true,
  });
});

test("preset colors reach the actual chat surface and keep Home independent", async ({
  page,
}) => {
  await page.goto("/profile#appearance");
  await page
    .getByRole("combobox", { name: "Theme preset", exact: true })
    .click();
  await page.getByRole("option", { name: "Dracula", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement)
          .getPropertyValue("--gx-bg")
          .trim(),
      ),
    )
    .toBe("#282a36");
  await page.goto("/chat");
  await expect(page.locator(".workspace-shell")).toHaveCSS(
    "background-color",
    "rgb(40, 42, 54)",
  );
  await expect(page.locator("#userInput")).toBeEnabled();
  await page.goto("/");
  expect(
    await page.evaluate(() => document.documentElement.dataset.gxAppearance),
  ).toBeUndefined();
});

test("system mode follows device changes and reduced motion skips the circular reveal", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/profile#appearance");
  await page.getByRole("radio", { name: "System", exact: true }).click();
  await expect(page.getByLabel("Background", { exact: true })).toHaveValue(
    "#0c0d0d",
  );
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(page.getByLabel("Background", { exact: true })).toHaveValue(
    "#f8faf9",
  );
  // Animations moved to General; reduced motion still applies to this page.
  await page.goto("/profile#general");
  await page
    .getByRole("radiogroup", { name: "Animations" })
    .getByRole("radio", { name: "Reduced", exact: true })
    .click();
  await page.goto("/profile#appearance");
  await expect(page.locator("html")).toHaveAttribute("data-gx-motion", "on");
  await page.evaluate(() => {
    const root = document.documentElement;
    const animate = root.animate.bind(root);
    Reflect.set(window, "__themeReveals", 0);
    root.animate = (frames, options) => {
      if (
        typeof options === "object" &&
        options.pseudoElement === "::view-transition-new(root)"
      )
        Reflect.set(
          window,
          "__themeReveals",
          Number(Reflect.get(window, "__themeReveals")) + 1,
        );
      return animate(frames, options);
    };
  });
  await page.getByRole("radio", { name: "Dark", exact: true }).click();
  // Dark is the default token set; the existing theme service removes data-theme.
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", "light");
  await expect(
    page.getByRole("radio", { name: "Dark", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(page.getByLabel("Background", { exact: true })).toHaveValue(
    "#0c0d0d",
  );
  await expect(page.locator("html")).not.toHaveAttribute(
    "data-gx-theme-transition",
    "true",
  );
  expect(await page.evaluate(() => Reflect.get(window, "__themeReveals"))).toBe(
    0,
  );
});

test("background-only edits copy complete JSON and import in a fresh browser context", async ({
  page,
  context,
  browser,
  baseURL,
}, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  // Exercise the clipboard fallback used when the async API is unavailable.
  await page.addInitScript(() => {
    navigator.clipboard.writeText = async () => {
      throw new DOMException("Not allowed", "NotAllowedError");
    };
  });
  await page.goto("/profile#appearance");
  await page.getByLabel("Background", { exact: true }).fill("#263636");
  await expect(
    page.getByRole("button", {
      name: "Reset to default settings",
      exact: true,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Copy theme", exact: true }).click();
  const toast = page.getByRole("status");
  await expect(toast).toContainText("Theme copied");
  const bounds = await toast.boundingBox();
  const viewportWidth = await page.evaluate(() => innerWidth);
  expect(
    Math.abs(bounds!.x + bounds!.width / 2 - viewportWidth / 2),
  ).toBeLessThan(2);
  expect(bounds!.y).toBeLessThan(25);
  expect(
    await toast.evaluate((element) =>
      element.contains(
        document.elementFromPoint(
          element.getBoundingClientRect().x + 30,
          element.getBoundingClientRect().y + 10,
        ),
      ),
    ),
  ).toBe(true);
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const snapshot = JSON.parse(copied);
  expect(snapshot).toMatchObject({
    format: "genyxo-theme",
    version: 1,
    mode: "dark",
    language: "en",
    appearance: {
      dark: { background: "#263636" },
      light: defaultAppearance.light,
    },
  });
  const other = await browser.newContext({ baseURL });
  try {
    const destination = await other.newPage();
    await authenticate(destination);
    await mockApi(destination);
    await destination.goto("/profile#appearance");
    await destination
      .getByRole("button", { name: "Import theme", exact: true })
      .click();
    const dialog = destination.getByRole("dialog", {
      name: "Import theme",
      exact: true,
    });
    await expect(dialog.getByLabel("Theme code")).toHaveAttribute(
      "placeholder",
      "genyxo-theme",
    );
    await dialog.getByLabel("Theme code").fill(copied);
    await dialog
      .getByRole("button", { name: "Import theme", exact: true })
      .click();
    await expect(dialog).toHaveCount(0);
    await expect(
      destination.getByLabel("Background", { exact: true }),
    ).toHaveValue("#263636");
    expect(
      await destination.evaluate(() =>
        JSON.parse(localStorage.getItem("genyxo.appearance")!),
      ),
    ).toEqual(snapshot.appearance);
    await destination.reload();
    await expect(
      destination.getByLabel("Background", { exact: true }),
    ).toHaveValue("#263636");
  } finally {
    await other.close();
  }
  await page.screenshot({
    path: info.outputPath("feedback-viewport.png"),
    fullPage: false,
  });
});

test("icon tooltips render above content and modal close hover never changes geometry", async ({
  page,
}, info) => {
  await page.goto("/profile#appearance");
  for (const name of [
    "Import theme",
    "Copy theme",
    "System",
    "Light",
    "Dark",
  ]) {
    const control = page.getByRole(
      ["System", "Light", "Dark"].includes(name) ? "radio" : "button",
      { name, exact: true },
    );
    await control.hover();
    const tip = page.getByRole("tooltip");
    await expect(tip).toHaveText(name);
    const rect = await tip.boundingBox();
    expect(rect!.width).toBeGreaterThan(40);
    expect(rect!.x).toBeGreaterThanOrEqual(0);
    expect(rect!.y).toBeGreaterThanOrEqual(0);
    const button = await control.boundingBox();
    expect(
      Math.min(
        Math.abs(button!.y - rect!.y - rect!.height),
        Math.abs(rect!.y - button!.y - button!.height),
      ),
    ).toBeLessThanOrEqual(9);
  }
  await page.getByRole("button", { name: "Import theme", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Import theme",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await dialog.evaluate((element) =>
    Promise.all(element.getAnimations().map((animation) => animation.finished)),
  );
  const before = await dialog.boundingBox();
  await dialog.getByRole("button", { name: "Close", exact: true }).hover();
  await expect(page.getByRole("tooltip")).toHaveText("Close");
  const after = await dialog.boundingBox();
  expect(
    Math.abs(before!.x - after!.x) + Math.abs(before!.y - after!.y),
  ).toBeLessThan(1);
  expect(
    await dialog.evaluate(
      (element) =>
        element.scrollWidth <= element.clientWidth &&
        element.scrollHeight <= element.clientHeight,
    ),
  ).toBe(true);
  await page.screenshot({
    path: info.outputPath("modal-tooltip.png"),
    fullPage: false,
  });
});

test("font select stays attached while scrolling and animates dismissal", async ({
  page,
}, info) => {
  await page.goto("/profile#general");
  const trigger = page.getByRole("combobox", {
    name: "Response font",
    exact: true,
  });
  await expect(trigger).toBeVisible();
  // General is short; extra room lets the trigger scroll fully out of view.
  await page.addStyleTag({
    content: "[data-settings-content] { padding-top: 1400px; }",
  });
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const list = page.getByRole("listbox", {
    name: "Response font",
    exact: true,
  });
  await expect(list).toBeVisible();
  const gap = async () => {
    const a = await trigger.boundingBox(),
      b = await list.boundingBox();
    return Math.min(
      Math.abs(b!.y - a!.y - a!.height),
      Math.abs(a!.y - b!.y - b!.height),
    );
  };
  await expect.poll(gap).toBeLessThanOrEqual(8);
  const initial = (await trigger.boundingBox())!;
  const delta = Math.max(
    1,
    Math.min(40, (page.viewportSize()!.height - initial.y) / 2),
  );
  await page.mouse.move(600, 300);
  await page.mouse.wheel(0, -delta);
  await expect
    .poll(async () => (await trigger.boundingBox())!.y)
    .toBeGreaterThan(initial.y + delta / 2);
  await expect(list).toBeVisible();
  await expect.poll(gap).toBeLessThanOrEqual(8);
  await page.screenshot({
    path: info.outputPath("anchored-select.png"),
    fullPage: false,
  });
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(page.locator('[popover][data-state="closed"]')).toHaveCount(0);
  await expect(trigger).toBeFocused();

  // A large scroll moves the trigger below the viewport; its menu must not float
  // against the viewport edge after the reference itself disappears.
  await trigger.click();
  await expect(list).toBeVisible();
  await page.mouse.move(600, 300);
  await page.mouse.wheel(0, -1000);
  await expect
    .poll(async () => (await trigger.boundingBox())!.y)
    .toBeGreaterThan(page.viewportSize()!.height);
  await page.screenshot({ path: info.outputPath("offscreen-select.png") });
  await expect(list).toHaveCount(0);
  await expect(page.locator('[popover][data-state="closed"]')).toHaveCount(0);
  // Closing a detached menu must not focus/scroll the page back to its trigger.
  expect((await trigger.boundingBox())!.y).toBeGreaterThan(
    page.viewportSize()!.height,
  );
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  await expect(list).toBeVisible();
  await expect.poll(gap).toBeLessThanOrEqual(8);
  await page.keyboard.press("Escape");
});

test("sidebar hover controls and drag resizing persist without easing behind the pointer", async ({
  page,
}) => {
  await page.goto("/profile#appearance");
  const sidebar = page.getByRole("complementary", {
    name: "Settings navigation",
    exact: true,
  });
  const toggle = page.getByRole("button", {
    name: "Collapse sidebar",
    exact: true,
  });
  await page.getByRole("heading", { name: "Appearance", exact: true }).hover();
  await expect(toggle).toHaveCSS("opacity", "0");
  await sidebar.hover();
  await expect(toggle).toHaveCSS("opacity", "1");
  const handle = page.getByRole("separator", {
    name: "Resize settings sidebar",
    exact: true,
  });
  const rect = await handle.boundingBox();
  const initial = await sidebar.boundingBox();
  await page.mouse.move(rect!.x + rect!.width / 2, rect!.y + 80);
  await page.mouse.down();
  await page.mouse.move(rect!.x + rect!.width / 2 + 70, rect!.y + 80, {
    steps: 10,
  });
  await page.mouse.up();
  await expect
    .poll(async () => (await sidebar.boundingBox())!.width)
    .toBeGreaterThan(initial!.width + 50);
  const width = (await sidebar.boundingBox())!.width;
  await page.reload();
  await expect
    .poll(async () => (await sidebar.boundingBox())!.width)
    .toBe(width);
  await sidebar.hover();
  await toggle.click();
  const expand = page.getByRole("button", {
    name: "Expand sidebar",
    exact: true,
  });
  await page.getByRole("heading", { name: "Appearance", exact: true }).hover();
  await expect(expand).toHaveCSS("opacity", "1");
  await page.reload();
  await page.getByRole("heading", { name: "Appearance", exact: true }).hover();
  await expect(expand).toHaveCSS("opacity", "1");
  await sidebar.hover();
  await expect(expand).toHaveCSS("opacity", "1");
});

test("workspace theme overrides preserve Your theme across routes and reloads", async ({
  page,
}) => {
  await page.goto("/chat");
  await expect(page.locator(".workspace-shell")).toBeVisible();
  const saved = {
    ...defaultAppearance,
    light: {
      ...defaultAppearance.light,
      background: "#2e3440",
      foreground: "#f3f5f4",
      accent: "#88c0d0",
    },
    dark: {
      ...defaultAppearance.dark,
      background: "#2e3440",
      accent: "#88c0d0",
    },
  };
  await page.evaluate((value) => {
    localStorage.setItem("genyxo.appearance", JSON.stringify(value));
    localStorage.setItem("theme", "light");
    document.dispatchEvent(new Event("genyxo:theme"));
  }, saved);
  const open = async () => {
    await page.getByRole("button", { name: /Menu$/ }).click();
    await page.getByRole("menuitem", { name: "Theme", exact: true }).click();
  };
  const background = () =>
    page
      .locator(".workspace-shell")
      .evaluate((element) => getComputedStyle(element).backgroundColor);
  await expect.poll(background).toBe("rgb(46, 52, 64)");
  await open();
  await expect(
    page.getByRole("menuitemradio", { name: "Your theme", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(
    page.getByRole("menuitemradio", { name: "System", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("menuitemradio", { name: "Dark", exact: true }).click();
  await expect.poll(background).toBe("rgb(12, 13, 13)");
  expect(await page.evaluate(() => localStorage.getItem("theme"))).toBe(
    "light",
  );
  expect(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("genyxo.appearance")!),
    ),
  ).toEqual(saved);
  await page.reload();
  await expect.poll(background).toBe("rgb(12, 13, 13)");
  await open();
  await expect(
    page.getByRole("menuitemradio", { name: "Dark", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await page.getByRole("menuitemradio", { name: "Light", exact: true }).click();
  await expect.poll(background).toBe("rgb(248, 250, 249)");
  await page.goto("/profile#appearance");
  await expect(
    page.getByRole("heading", { name: "Appearance", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("radio", { name: "Light", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(46, 52, 64)",
  );
  await page.goto("/chat");
  await expect.poll(background).toBe("rgb(248, 250, 249)");
  await open();
  await expect(
    page.getByRole("menuitemradio", { name: "Light", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await page
    .getByRole("menuitemradio", { name: "Your theme", exact: true })
    .click();
  await expect.poll(background).toBe("rgb(46, 52, 64)");
  await page.reload();
  await expect.poll(background).toBe("rgb(46, 52, 64)");
});

test("custom theme contrast reaches credits, notifications and support while Home stays static", async ({
  page,
}) => {
  await page.goto("/chat");
  const account = page.getByRole("button", { name: /150 credits, Menu$/ });
  await expect(account).toBeVisible();
  await page.evaluate((value) => {
    const custom = {
      ...value,
      light: {
        ...value.light,
        background: "#2e3440",
        foreground: "#f3f5f4",
        accent: "#88c0d0",
      },
    };
    localStorage.setItem("genyxo.appearance", JSON.stringify(custom));
    localStorage.setItem("theme", "light");
    document.dispatchEvent(new Event("genyxo:theme"));
  }, defaultAppearance);
  const credit = await account.getByText("150 credits").evaluate((element) => ({
    text: getComputedStyle(element).color,
    background: getComputedStyle(element.closest("aside")!).backgroundColor,
  }));
  const hex = (rgb: string) =>
    "#" +
    rgb
      .match(/[\d.]+/g)!
      .slice(0, 3)
      .map((value) => Math.round(Number(value)).toString(16).padStart(2, "0"))
      .join("");
  expect(
    contrastRatio(hex(credit.text), hex(credit.background)),
  ).toBeGreaterThanOrEqual(4.5);
  await page.goto("/notifications");
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(46, 52, 64)",
  );
  await expect(
    page.getByRole("heading", { name: "Notifications", exact: true }),
  ).toHaveCSS("color", "rgb(243, 245, 244)");
  await expect(
    page.getByText("No notifications yet", { exact: true }),
  ).toBeVisible();
  await page.goto("/support");
  await expect(page.locator("body")).toHaveCSS(
    "background-color",
    "rgb(46, 52, 64)",
  );
  await expect(page.locator("html")).toHaveAttribute("data-gx-tone", "dark");
  // Dark accent colors need a readable action label across every gradient stop.
  await page.evaluate(() => {
    const value = JSON.parse(localStorage.getItem("genyxo.appearance")!);
    value.light.accent = "#474747";
    localStorage.setItem("genyxo.appearance", JSON.stringify(value));
    document.dispatchEvent(new Event("genyxo:appearance"));
  });
  const action = await page
    .getByRole("button", { name: "Submit Ticket", exact: true })
    .evaluate((element) => ({
      text: getComputedStyle(element).color,
      stops:
        getComputedStyle(element).backgroundImage.match(/rgb\([^)]*\)/g) || [],
    }));
  expect(action.stops.length).toBeGreaterThan(0);
  for (const stop of action.stops)
    expect(contrastRatio(hex(action.text), hex(stop))).toBeGreaterThanOrEqual(
      4.5,
    );
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveAttribute("data-gx-appearance");
  expect(
    await page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--gx-bg"),
    ),
  ).toBe("");
  expect(
    await page.evaluate(() =>
      document.documentElement.style.getPropertyValue("--darker-color"),
    ),
  ).toBe("");
});

test("profile language shortcut still focuses the interface language control", async ({
  page,
}) => {
  await page.goto("/profile#language");
  const control = page.getByRole("combobox", {
    name: "Interface language",
    exact: true,
  });
  await expect(page.locator("main h1")).toHaveText("General");
  await expect(control).toBeFocused();
  await expect(control).toBeInViewport();
  await page.getByRole("button", { name: "Profile menu", exact: true }).click();
  await page.getByRole("menuitem", { name: /Language/ }).click();
  await expect(page.getByRole("menuitemradio", { name: "English", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await page.goto("/notifications");
  await page.getByRole("button", { name: /credits, Menu$/ }).click();
  await page.getByRole("menuitem", { name: "Language", exact: true }).click();
  await expect(page).toHaveURL(/\/profile#language$/);
  await expect(control).toBeFocused();
  await expect(control).toBeInViewport();
});

test("account switches language in place and keeps the current language on failure", async ({
  page,
}) => {
  await page.goto("/notifications");
  const trigger = page.getByRole("button", {
    name: "Profile menu",
    exact: true,
  });
  await trigger.click();
  const language = page.getByRole("menuitem", { name: /Language/ });
  await language.click();
  await expect(
    page.getByRole("menuitemradio", { name: "English", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(language).toBeFocused();
  await language.click();
  await page.route(
    "**/locales/de.json",
    (route) => route.fulfill({ status: 503 }),
    { times: 1 },
  );
  await page.getByRole("menuitemradio", { name: "Deutsch" }).click();
  await expect(page.getByRole("menu").getByRole("alert")).toContainText(
    "Deutsch",
  );
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await page.getByRole("menuitem", { name: "Try again" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(page.getByRole("menu")).toContainText("Deutsch");
  await expect(page).toHaveURL(/\/notifications$/);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
  await expect(page.locator("button[aria-haspopup=menu]:focus")).toHaveCount(1);
});

test("mobile account sheet fits small screens and shares live chat credits", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/chat");
  await expect(page.locator("#creditBalance")).toHaveText("150");
  await page.locator(".header-right button[aria-haspopup=menu]").click();
  const sheet = page.locator("dialog:modal");
  await expect(sheet).toBeVisible();
  await page.evaluate(() =>
    document.dispatchEvent(new CustomEvent("genyxo:balance", { detail: 1234 })),
  );
  await expect(sheet.locator('a[href="/profile#usage"]')).toContainText(
    "1,234",
  );
  await expect(page.locator("#creditBalance")).toHaveText("1,234");
  await expect(
    sheet.getByRole("menuitem", { name: "Sign out" }),
  ).toBeInViewport();
  await sheet.getByRole("menuitem", { name: /Language/ }).click();
  await expect(sheet.getByRole("menuitemradio")).toHaveCount(6);
  expect(
    await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBeTruthy();
  await page.mouse.click(12, 12);
  await expect(sheet).toHaveCount(0);
});

test("account switches language without overriding a later navigation", async ({
  page,
}) => {
  await page.goto("/notifications");
  await page.getByRole("button", { name: "Profile menu", exact: true }).click();
  const menu = page.getByRole("menu");
  await expect(menu.locator('a[href="/profile#general"]')).toHaveText(
    "Settings",
  );
  await expect(menu.locator('a[href="/profile#usage"]')).toContainText("150");
  await menu.locator('[data-page="language"]').click();
  await expect(
    menu.getByRole("menuitemradio", { name: /Auto-detect/ }),
  ).toContainText("English");
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/locales/de.json", async (route) => {
    await waiting;
    await route.continue();
  });
  await menu.getByRole("menuitemradio", { name: "Deutsch" }).click();
  await expect(menu.locator("[aria-busy=true]")).toBeVisible();
  await page.keyboard.press("Escape");
  await menu.locator('[data-page="help"]').click();
  await expect(menu.getByText("Help Center")).toBeVisible();
  release();
  await expect(page.locator("html")).toHaveAttribute("lang", "de");
  await expect(menu.locator('a[href="/support#ticketSubject"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog[open]")).toHaveCount(0);
});
