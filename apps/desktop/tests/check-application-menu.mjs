// Independent reference: Windows desktop top-left menu, rebranded for Genyxo.
// Do not import menu definitions here: a missing command must fail this check.
import assert from "node:assert/strict";

const reference = {
  File: "New Chat@Ctrl+N|New Code Window@Alt+Ctrl+Shift+N|-|New Project…|-|Open File…@Alt+Ctrl+Shift+O|Open Folder…@Ctrl+Shift+O|-|Settings@Ctrl+,|-|Close Window@Ctrl+W|-|Exit",
  Edit: "Undo@Ctrl+Z|Redo@Ctrl+Y|-|Cut@Ctrl+X|Copy@Ctrl+C|Paste@Ctrl+V|Delete|Select All@Ctrl+A|-|Find…@Ctrl+F|Find Next@F3|Find Previous@Shift+F3|-|Find in Files…",
  View: "Command Palette…@Ctrl+K|Sidebar@Ctrl+B|-|Changes@Ctrl+Shift+G|Browser@Ctrl+Shift+B|Files@Ctrl+Shift+F|Terminal@Ctrl+`|Side Chat@Ctrl+;|Close Pane@Ctrl+\\|-|Split View|-|Actual Size@Ctrl+0|Zoom In@Ctrl++|Zoom Out@Ctrl+-|Select Text with the Keyboard|-|Full Screen@F11|-|Reload@F5",
  Go: "Back@Alt+←|Forward@Alt+→|-|Genyxo|Code|-|Previous Chat@Ctrl+Shift+[|Next Chat@Ctrl+Shift+]|-|Search…@Ctrl+Shift+K",
  Window: "Move to New Window|-|Main Window",
  Help: "Genyxo Help@F1|Keyboard Shortcuts@Ctrl+/|View Changelog|-|Troubleshooting|-|Get Support|Send Feedback…|-|Usage Policy|Privacy Policy|Terms of Service|-|Check for Updates…|About Genyxo",
};

const label = (name) => ({ name, exact: true });
const trigger = (page) => page.getByRole("button", label("Application menu"));
const shell = (page) => page.getByRole("menu", label("Application menu"));
const item = (scope, name) => scope.getByRole("menuitem", label(name));
const pane = (page, name) => page.getByRole("menu", label(name));

async function focused(locator) {
  assert.ok(
    await locator.evaluate(async (el) => {
      for (let frame = 0; frame < 3 && el !== document.activeElement; frame++)
        await new Promise(requestAnimationFrame);
      return el === document.activeElement;
    }),
    "Focus did not reach " + (await locator.getAttribute("aria-label")),
  );
}

async function inBounds(menu) {
  const result = await menu.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return {
      x: r.x,
      y: r.y,
      right: r.right,
      bottom: r.bottom,
      vw: innerWidth,
      vh: innerHeight,
      width: r.width,
      height: r.height,
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    };
  });
  assert.ok(
    result.x >= -1 &&
      result.y >= -1 &&
      result.right <= result.vw + 1 &&
      result.bottom <= result.vh + 1 &&
      result.width > 0 &&
      result.height > 0 &&
      result.scrollWidth <= result.clientWidth + 1,
    `Menu clipped: ${JSON.stringify(result)}`,
  );
}

export async function checkApplicationMenu(page) {
  const button = trigger(page),
    root = shell(page);
  await button.focus();
  await page.keyboard.press("Space");
  await root.waitFor();
  assert.deepEqual(
    await root
      .getByRole("menuitem")
      .evaluateAll((rows) => rows.map((el) => el.getAttribute("aria-label"))),
    Object.keys(reference),
  );
  await inBounds(root);
  await focused(item(root, "File"));
  await page.keyboard.press("ArrowDown");
  await focused(item(root, "Edit"));
  await page.keyboard.press("ArrowRight");
  await focused(item(pane(page, "Edit"), "Undo"));
  await page.keyboard.press("Escape");
  await pane(page, "Edit").waitFor({ state: "hidden" });
  await focused(item(root, "Edit"));
  await page.keyboard.press("Escape");
  await root.waitFor({ state: "hidden" });
  await focused(button);

  await button.press("Enter");
  for (const [group, rows] of Object.entries(reference)) {
    // Open by pointer just as the reference cascading menu does. No leaf runs.
    await item(root, group).hover();
    const child = pane(page, group);
    await child.waitFor();
    await inBounds(child);
    const actual = await child
      .locator('[role^="menuitem"], [role="separator"]')
      .evaluateAll((items) =>
        items.map((el) => {
          if (el.getAttribute("role") === "separator") return "-";
          const hint = el.querySelector("kbd")?.textContent;
          return el.getAttribute("aria-label") + (hint ? "@" + hint : "");
        }),
      );
    assert.deepEqual(
      actual,
      rows.split("|"),
      `Order, shortcuts and separators: ${group}`,
    );
    if (group === "Window")
      assert.equal(
        await child
          .getByRole("menuitemcheckbox", label("Main Window"))
          .getAttribute("aria-checked"),
        "true",
      );
  }
  await item(root, "Help").click();
  await item(pane(page, "Help"), "Keyboard Shortcuts").click();
  await page.getByRole("dialog", label("Keyboard Shortcuts")).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  // A double-dispatched sidebar chord ends in its original state.
  const sidebar = page.getByRole("navigation", label("Workspace"));
  await page.keyboard.press("Control+b");
  await sidebar.waitFor({ state: "hidden" });
  await page.keyboard.press("Control+b");
  await sidebar.waitFor();
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog", { name: /Command Palette/i }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
}

export async function checkScaledMenu(page) {
  assert.equal(await page.locator("html").getAttribute("data-zoom"), "200");
  await page.setViewportSize({ width: 390, height: 380 });
  const button = trigger(page),
    root = shell(page);
  await button.press("Space");
  await root.waitFor();
  await inBounds(root);
  await item(root, "View").press("Enter");
  const view = pane(page, "View");
  await view.waitFor();
  await inBounds(view);
  assert.ok(
    await view.evaluate(
      (el) =>
        el.scrollHeight > el.clientHeight &&
        ["auto", "scroll"].includes(getComputedStyle(el).overflowY),
    ),
    "Long menu cannot scroll at 390×380 / 200%",
  );
  await page.keyboard.press("End");
  const bottom = item(view, "Reload");
  await focused(bottom);
  assert.ok(
    await bottom.evaluate((el) => {
      const p = el.closest('[role="menu"]').getBoundingClientRect(),
        rect = el.getBoundingClientRect();
      return rect.top >= p.top - 1 && rect.bottom <= p.bottom + 1;
    }),
    "Keyboard focus scrolled off-screen",
  );
  await page.keyboard.press("Escape");
  await focused(item(root, "View"));
  await page.keyboard.press("Escape");
  await focused(button);
}

export async function inMenu(page, category, fn) {
  await trigger(page).click();
  await item(shell(page), category).click();
  await fn(pane(page, category));
}

export async function menuCommand(page, category, name, role) {
  await inMenu(page, category, async (menu) => {
    const row = role
      ? menu.getByRole(role, label(name))
      : menu.locator(`[role^="menuitem"][aria-label=${JSON.stringify(name)}]`);
    await row.click();
  });
}

// The page is a fresh signed-out fixture, never a person's Windows session.
export async function checkMenuCommands(page) {
  const command = (category, name, role) =>
    menuCommand(page, category, name, role);
  async function dismissDialog(name) {
    const dialog = page.getByRole("dialog", label(name));
    await dialog.waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
  }
  // Explicit choice of a local text file only, including hostile-looking text.
  async function pick(name, mimeType, buffer) {
    const pending = page.waitForEvent("filechooser");
    await command("File", "Open File…");
    await (await pending).setFiles({ name, mimeType, buffer });
  }
  await pick(
    "example.html",
    "text/html",
    Buffer.from("<b>not markup</b>\nplain text"),
  );
  const preview = page.getByRole("dialog", label("File preview"));
  await preview.getByText("<b>not markup</b>", { exact: false }).waitFor();
  assert.equal(await preview.locator("pre b").count(), 0);
  await dismissDialog("File preview");
  await pick("broken.txt", "text/plain", Buffer.from([0xff, 0x00]));
  await dismissDialog("Action unavailable");

  await command("File", "Open Folder…");
  const folder = page.getByRole("dialog", label("Local folder"));
  await folder.getByRole("heading", label("QA folder")).waitFor();
  assert.deepEqual(await folder.getByRole("listitem").allTextContents(), [
    "one.md",
    "two.csv",
  ]);
  await dismissDialog("Local folder");
  await command("File", "Open Folder…");
  await dismissDialog("Action unavailable");

  await command("File", "New Code Window");
  await command("Window", "Main Window", "menuitemcheckbox");
  await command("View", "Full Screen");
  assert.deepEqual(await page.evaluate(() => window.desktopQaMenuActions), [
    "new-code-window",
    "main-window",
    "full-screen",
  ]);
  // File preview is unsaved: neither F5 nor Ctrl+W can drop it silently.
  for (const key of ["F5", "Control+w"]) {
    await page.keyboard.press(key);
    const confirmation = page.getByRole("dialog", label("Unsaved work"));
    await confirmation.waitFor();
    await guardRepeatedHostKeys(1);
    await confirmation.getByRole("button", label("Keep window open")).click();
    await confirmation.waitFor({ state: "hidden" });
  }
  assert.equal(
    await page.evaluate(() => window.desktopQaMenuActions.length),
    3,
  );

  // Repeats still consume browser/host defaults without dispatching a command,
  // including after an unsaved-work confirmation has been cancelled.
  async function guardRepeatedHostKeys(expectedDialogs) {
    const originBeforeRepeats = page.url();
    const repeats = await page.evaluate(() =>
      [
        ["F5", "F5", false],
        ["r", "KeyR", true],
        ["w", "KeyW", true],
      ].map(([key, code, ctrlKey]) => {
        const e = new KeyboardEvent("keydown", {
          key,
          code,
          ctrlKey,
          repeat: true,
          bubbles: true,
          cancelable: true,
        });
        const allowed = (document.activeElement ?? document).dispatchEvent(e);
        return { key, prevented: e.defaultPrevented, allowed };
      }),
    );
    assert.ok(
      repeats.every((event) => event.prevented && !event.allowed),
      `Held close/reload leaked its default: ${JSON.stringify(repeats)}`,
    );
    assert.equal(await page.getByRole("dialog").count(), expectedDialogs);
    assert.equal(
      await page.evaluate(() => window.desktopQaMenuActions.length),
      3,
    );
    assert.equal(page.url(), originBeforeRepeats);
  }
  await guardRepeatedHostKeys(0);

  await command("Go", "Code", "menuitemcheckbox");
  assert.equal(
    await page.getByTestId("native-prompt").getAttribute("readonly"),
    "",
  );
  await command("Go", "Back");
  await command("Go", "Forward");
  await command("Go", "Genyxo", "menuitemcheckbox");

  for (const [name, title] of [
    ["Genyxo Help", "Genyxo Help"],
    ["View Changelog", "Changelog"],
    ["Troubleshooting", "Local diagnostics"],
    ["About Genyxo", "About Genyxo"],
  ]) {
    await command("Help", name);
    await dismissDialog(title);
  }
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: /Command Palette/i });
  const search = palette.getByRole("searchbox", label("Search commands"));
  await search.fill("about genyxo");
  await search.press("Enter");
  await dismissDialog("About Genyxo");
}
