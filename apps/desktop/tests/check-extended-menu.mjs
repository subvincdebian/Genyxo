// Ordinary renderer integration with a strict, local-only mock IPC harness.
import assert from "node:assert/strict";
import { inMenu, menuCommand } from "./check-application-menu.mjs";

const exact = (name) => ({ name, exact: true });
const button = (s, name) => s.getByRole("button", exact(name));
const projectSurface = (page) => page.locator("[data-local-projects]");

async function closeDialog(page, name) {
  const dialog = page.getByRole("dialog", exact(name));
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

async function pickFrom(page, control, name, mimeType, text) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    control.click(),
  ]);
  await chooser.setFiles({ name, mimeType, buffer: Buffer.from(text) });
}

async function checkManualTerminal(page) {
  for (const attempt of [1, 2, 3]) {
    await menuCommand(page, "View", "Terminal");
    assert.deepEqual(
      await page.evaluate(() => window.desktopQaTerminalAttempts),
      Array.from({ length: attempt }, () => ({})),
      "Terminal must send no program, arguments, directory, or prompt",
    );
    if (attempt === 3) await closeDialog(page, "Action unavailable");
    else assert.equal(await page.getByRole("dialog").count(), 0);
  }
}

async function checkOfflineBrowser(page) {
  const surfaceName = "Offline browser";
  await menuCommand(page, "View", "Browser");
  const browser = page.getByRole("complementary", exact(surfaceName));
  await browser.waitFor();
  const open = button(browser, "Open HTML file…");
  await pickFrom(
    page,
    open,
    "hello.html",
    "text/html",
    `<!DOCTYPE html>
    <title>Local fixture</title>
    <h1>Offline test content</h1>
    <p><strong>Bold, offline</strong></p>
    <img src="https://no-request.invalid/image" onerror="top.__qaMarkupRan=1">
    <script>top.__qaMarkupRan=1</script>
    <a href="https://no-request.invalid/link">Unfollowable link</a>
    <form action="https://no-request.invalid/form"><input name="private"></form>
  `,
  );
  const htmlDocument = browser.getByRole("article", exact("HTML document"));
  await htmlDocument
    .getByRole("heading", exact("Offline test content"))
    .waitFor();
  assert.equal(
    await htmlDocument.locator("strong").textContent(),
    "Bold, offline",
  );
  assert.equal(
    await htmlDocument
      .locator(
        "iframe, object, embed, form, input, img, script, [src], [href], [onerror]",
      )
      .count(),
    0,
  );
  assert.equal(await page.evaluate(() => window.__qaMarkupRan), undefined);
  // Global route/popup sentinels in the harness additionally catch outward effects.
  await menuCommand(page, "View", "Close Pane");
  await browser.waitFor({ state: "hidden" });
  assert.equal(
    await page.getByRole("article", exact("HTML document")).count(),
    0,
  );
}

async function checkSplits(page) {
  const split = page.locator(".native-space.native-split");
  const files = page.getByRole("complementary", exact("Files panel"));
  for (const view of ["Split View", "Side Chat"]) {
    await menuCommand(page, "View", view);
    await split.waitFor();
    await files.waitFor();
    assert.equal(await page.getByTestId("native-prompt").count(), 1);
    // Both panes are attached to the same workspace, not a new Account session.
    assert.ok(
      await split.evaluate(
        (el) =>
          el.querySelectorAll('[data-testid="native-prompt"]').length === 1,
      ),
    );
    await menuCommand(page, "View", "Close Pane");
    await split.waitFor({ state: "hidden" });
    await files.waitFor({ state: "hidden" });
  }
}

async function checkCaretAndLocalSearch(page) {
  await menuCommand(page, "View", "Select Text with the Keyboard");
  const [choice] = await Promise.all([
    page.waitForEvent("filechooser"),
    menuCommand(page, "File", "Open File…"),
  ]);
  const text = "Keyboard-only proof\nlocal preview needle";
  await choice.setFiles({
    name: "sample.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(text),
  });
  const field = page.getByRole("textbox", exact("sample.txt"));
  await field.waitFor();
  assert.equal(await field.getAttribute("readonly"), "");
  await field.press("Control+a");
  assert.deepEqual(
    await field.evaluate((input) => [input.selectionStart, input.selectionEnd]),
    [0, text.length],
  );
  await field.press("x");
  assert.equal(await field.inputValue(), text);
  await closeDialog(page, "File preview");
  await menuCommand(page, "View", "Select Text with the Keyboard");

  const before = await page.evaluate(
    () =>
      window.desktopQaCalls.filter((x) => x === "desktop_recent_conversations")
        .length,
  );
  await menuCommand(page, "Go", "Search…");
  const query = page.getByRole("searchbox", exact("Search this window"));
  await query.fill("local preview needle");
  await page
    .getByRole("dialog")
    .getByText("Matches: 1", { exact: true })
    .waitFor();
  await page
    .getByRole("dialog")
    .getByText("local preview needle", { exact: false })
    .waitFor();
  assert.equal(
    await page.getByRole("searchbox", exact("Search recent chats")).count(),
    0,
  );
  assert.equal(
    await page.evaluate(
      () =>
        window.desktopQaCalls.filter(
          (x) => x === "desktop_recent_conversations",
        ).length,
    ),
    before,
  );
  await page.keyboard.press("Escape");
  await query.waitFor({ state: "hidden" });
}

export async function createLocalProject(page, name, file, source) {
  const projects = projectSurface(page);
  const newName = projects.getByLabel("Project name", { exact: true });
  const attach = projects.getByLabel("Add text files", { exact: true });
  await menuCommand(page, "File", "New Project…");
  await newName.fill(name);
  await button(projects, "Create project").click();
  await attach.setInputFiles({
    name: file,
    mimeType: "text/plain",
    buffer: Buffer.from(source),
  });
  await button(projects, file).waitFor();
  await page.keyboard.press("Escape");
  await projects.waitFor({ state: "hidden" });
}

export async function verifyEmptyLocalProject(page, name) {
  const projects = projectSurface(page);
  await button(page, "Projects").click();
  await projects
    .getByRole("combobox", { name: /^Project/ })
    .selectOption({ label: name });
  await projects
    .getByText("No files in this session.", { exact: true })
    .waitFor();
  await page.keyboard.press("Escape");
  await projects.waitFor({ state: "hidden" });
}

async function checkLocalProjects(page) {
  const projects = projectSurface(page);
  const attach = projects.getByLabel("Add text files", { exact: true });
  const scope = projects.getByRole("combobox", { name: /^Project/ });
  const source = "First line\nNeedle <b>is literal</b>\n";
  async function search() {
    await menuCommand(page, "Edit", "Find in Files…");
    const query = projects.getByLabel("Search file contents", { exact: true });
    await query.fill("needle");
  }
  await button(page, "Projects").click();
  await projects.getByText("No local projects yet.", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await createLocalProject(page, "QA Notes", "alpha.txt", source);
  await createLocalProject(page, "QA Plan", "beta.md", source);
  await search();
  const alpha = projects.getByRole("button", { name: /alpha\.txt:2.*Needle/i });
  const beta = projects.getByRole("button", { name: /beta\.md:2.*Needle/i });
  await alpha.waitFor();
  await beta.waitFor();
  await scope.selectOption({ label: "QA Plan" });
  await alpha.waitFor({ state: "hidden" });
  await beta.click();
  const preview = projects.getByRole("region", exact("File preview"));
  assert.equal(
    await preview.locator("pre").textContent(),
    "Needle <b>is literal</b>",
  );
  assert.equal(await preview.locator("pre b").count(), 0);
  await page.keyboard.press("Escape");
  await projects.waitFor({ state: "hidden" });
  await button(page, "Projects").click();
  await scope.selectOption({ label: "QA Plan" });
  await attach.setInputFiles([
    {
      name: "not-imported.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("valid text"),
    },
    {
      name: "too-big.txt",
      mimeType: "text/plain",
      buffer: Buffer.alloc(64 * 1024 + 1, 0x61),
    },
  ]);
  await projects
    .getByRole("alert")
    .getByText(/Nothing was imported\./)
    .waitFor();
  assert.equal(await button(projects, "not-imported.txt").count(), 0);
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button(projects, "Export project").click(),
  ]);
  assert.match(download.suggestedFilename(), /\.json$/);
  const chunks = [];
  for await (const chunk of await download.createReadStream())
    chunks.push(chunk);
  const backup = Buffer.concat(chunks);
  assert.deepEqual(JSON.parse(backup.toString("utf8")), {
    version: 1,
    kind: "genyxo-local-project",
    name: "QA Plan",
    files: [{ name: "beta.md", text: source }],
  });
  await page.reload();
  await page.getByRole("main").waitFor();
  await button(page, "Projects").click();
  await scope.selectOption({ label: "QA Plan" });
  await projects
    .getByText("No files in this session.", { exact: true })
    .waitFor();
  await projects
    .getByLabel("Open project backup", { exact: true })
    .setInputFiles({
      name: "qa-project.json",
      mimeType: "application/json",
      buffer: backup,
    });
  await button(projects, "beta.md").waitFor();
  await page.keyboard.press("Escape");
  await projects.waitFor({ state: "hidden" });
}

export async function checkExtendedMenu(page) {
  await checkManualTerminal(page);
  await checkOfflineBrowser(page);
  await checkSplits(page);
  await checkCaretAndLocalSearch(page);
  await checkLocalProjects(page);
  await inMenu(page, "Go", async (menu) => {
    for (const name of ["Previous Chat", "Next Chat"])
      assert.ok(await menu.getByRole("menuitem", exact(name)).isDisabled());
  });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  const draft = page.getByTestId("native-prompt");
  await draft.fill("Keep this first local draft");
  await menuCommand(page, "File", "New Chat");
  await button(page.getByRole("dialog"), "Keep draft and start new").click();
  assert.equal(await draft.inputValue(), "");
  await draft.fill("Keep this second local draft");
  await menuCommand(page, "Go", "Previous Chat");
  assert.equal(await draft.inputValue(), "Keep this first local draft");
  await menuCommand(page, "Go", "Next Chat");
  assert.equal(await draft.inputValue(), "Keep this second local draft");
  await draft.fill("");
  await inMenu(page, "Window", async (menu) => {
    assert.ok(
      await menu
        .getByRole("menuitem", exact("Move to New Window"))
        .isDisabled(),
      "A connected chat cannot be moved without account/session transfer",
    );
  });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
}
