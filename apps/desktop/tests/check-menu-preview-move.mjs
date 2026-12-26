// Source and destination renderer integration; native windows and consent are mocked.
import assert from "node:assert/strict";
import { menuCommand } from "./check-application-menu.mjs";

const exact = (name) => ({ name, exact: true });

async function dismiss(page, name) {
  const dialog = page.getByRole("dialog", exact(name));
  await dialog.waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

export async function checkMoveLocalPreview(page) {
  const preview = {
    view: "file",
    name: "movable.txt",
    text: "Uniquely movable local fixture\n<b>literal</b>",
    shortened: false,
  };
  const draft = page.getByTestId("native-prompt");
  await draft.fill("Never transfer this draft");
  const [fileChooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    menuCommand(page, "File", "Open File…"),
  ]);
  await fileChooser.setFiles({
    name: preview.name,
    mimeType: "text/plain",
    buffer: Buffer.from(preview.text),
  });
  await dismiss(page, "File preview");

  const asks = () => page.evaluate(() => window.desktopQaMoveAttempts);
  assert.deepEqual(await asks(), []);

  for (const attempt of [1, 2, 3]) {
    await menuCommand(page, "Window", "Move to New Window");
    assert.deepEqual(
      await asks(),
      Array.from({ length: attempt }, () => ({ preview })),
    );
    if (attempt === 2) await dismiss(page, "Action unavailable");
  }
  assert.equal(await draft.inputValue(), "Never transfer this draft");
  await menuCommand(page, "Go", "Search…");
  await page
    .getByRole("searchbox", exact("Search this window"))
    .fill("Uniquely movable local fixture");
  const search = page.getByRole("dialog");
  await search.getByText("No matches.", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await search.waitFor({ state: "hidden" });

  await menuCommand(page, "View", "Browser");
  const browser = page.getByRole("complementary", exact("Offline browser"));
  const html = {
    view: "html",
    name: "moved.html",
    text: "<h1>Moved HTML source fixture</h1>",
    shortened: false,
  };
  const [htmlChooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    browser.getByRole("button", exact("Open HTML file…")).click(),
  ]);
  await htmlChooser.setFiles({
    name: html.name,
    mimeType: "text/html",
    buffer: Buffer.from(html.text),
  });
  const document = browser.getByRole("article", exact("HTML document"));
  await document
    .getByRole("heading", exact("Moved HTML source fixture"))
    .waitFor();
  await menuCommand(page, "Window", "Move to New Window");
  assert.deepEqual((await asks()).at(-1), { preview: html });
  await document.waitFor({ state: "hidden" });
  await browser.waitFor();
  assert.equal(await draft.inputValue(), "Never transfer this draft");
}

export async function checkPreviewRecipient(board) {
  for (const view of ["file", "html"]) {
    const receipt = view === "file" ? 4321 : 1234;
    const proof = `Received isolated ${view} fixture`;
    const preview = {
      view,
      name: `transfer.${view === "file" ? "txt" : "html"}`,
      text: view === "file" ? proof : `<h1>${proof}</h1>`,
      shortened: false,
    };
    const code = await board("unavailable", {
      windowLabel: "code-window",
      pendingPreview: { receipt, preview },
    });
    const surface =
      view === "file"
        ? code.getByRole("dialog", exact("File preview"))
        : code.getByRole("article", exact("HTML document"));
    await surface.getByText(proof, { exact: true }).waitFor();
    await code.waitForFunction(
      () => window.desktopQaPreviewReceipts.length === 1,
    );
    assert.deepEqual(
      await code.evaluate(() => window.desktopQaPreviewReceipts),
      [{ receipt }],
    );
    const calls = await code.evaluate(() => window.desktopQaCalls);
    assert.equal(
      calls.filter((x) => x === "desktop_menu_receive_preview").length,
      1,
    );
    assert.ok(
      !calls.some((x) =>
        /desktop_(?:account|chat|recent_conversations|model_catalog)/.test(x),
      ),
      "The isolated Code window reached an Account IPC command",
    );
    await code.close();
  }
}
