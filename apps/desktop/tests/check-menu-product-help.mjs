// Headless integration only: mock clipboard, never open policy URLs or send feedback.
import assert from "node:assert/strict";
import { menuCommand } from "./check-application-menu.mjs";

const exact = (name) => ({ name, exact: true });
const button = (scope, name) => scope.getByRole("button", exact(name));

async function dismiss(page, dialog) {
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

async function exportText(page, dialog) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button(dialog, "Export draft").click(),
  ]);
  assert.match(download.suggestedFilename(), /\.txt$/i);
  const bytes = [];
  for await (const part of await download.createReadStream()) bytes.push(part);
  return Buffer.concat(bytes).toString("utf8");
}

export async function checkProductHelp(page) {
  await page.evaluate(() => {
    window.desktopQaClipboard = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        async writeText(text) {
          window.desktopQaClipboard.push(text);
        },
      },
    });
  });
  const callCount = () => page.evaluate(() => window.desktopQaCalls.length);
  const origin = page.url();
  const dialog = page.getByRole("dialog");
  const beforeContact = await callCount();
  await menuCommand(page, "Help", "Genyxo Help");
  await dialog.getByRole("heading", exact("Desktop quick start")).waitFor();
  await dismiss(page, dialog);
  for (const [i, [row, title]] of [
    ["Get Support", "Support draft"],
    ["Send Feedback…", "Feedback draft"],
  ].entries()) {
    await menuCommand(page, "Help", row);
    await page.getByRole("dialog", exact(title)).waitFor();
    const subject = dialog.getByRole("textbox", exact("Subject"));
    const message = dialog.getByRole("textbox", exact("Message"));
    const includeBuild = dialog.getByRole(
      "checkbox",
      exact("Include build information"),
    );
    await subject.waitFor();
    assert.equal(await subject.inputValue(), "");
    assert.equal(await message.inputValue(), "");
    assert.equal(await includeBuild.isChecked(), false);
    await subject.fill(`QA matter ${i}`);
    await message.fill(`Synthetic local QA text ${i}, never transmitted`);
    const plain = await exportText(page, dialog);
    assert.match(plain, new RegExp(`QA matter ${i}`));
    assert.match(plain, new RegExp(`Synthetic local QA text ${i}`));
    assert.doesNotMatch(
      plain,
      /0\.1\.0|signed-out|QA (?:latest|oldest) summary/,
    );
    await includeBuild.check();
    await button(dialog, "Copy draft").click();
    const copy = await page.evaluate(() => window.desktopQaClipboard.at(-1));
    assert.match(copy, /0\.1\.0/);
    assert.match(copy, new RegExp(`Synthetic local QA text ${i}`));
    assert.doesNotMatch(copy, /QA (?:latest|oldest) summary/);
    assert.equal(
      await dialog.getByRole("button", { name: /^Send$/ }).count(),
      0,
    );
    if (i === 1) {
      await page.evaluate(() => {
        navigator.clipboard.writeText = async () => {
          throw new Error("QA denied clipboard write");
        };
      });
      await button(dialog, "Copy draft").click();
      const manual = dialog.getByRole("textbox", exact("Manual copy"));
      await manual.waitFor();
      assert.equal(await manual.getAttribute("readonly"), "");
      assert.equal(await manual.inputValue(), copy);
      await button(dialog, "Select all text").click();
      assert.equal(
        await manual.evaluate((el) => el.selectionEnd - el.selectionStart),
        copy.length,
      );
      await page.evaluate(() => {
        navigator.clipboard.writeText = async (text) => {
          window.desktopQaClipboard.push(text);
        };
      });
    }
    await dismiss(page, dialog);
  }
  assert.equal(await callCount(), beforeContact);

  for (const [row, path] of [
    ["Usage Policy", "/policies/terms-of-service#prohibited"],
    ["Privacy Policy", "/policies/privacy-policy"],
    ["Terms of Service", "/policies/terms-of-service"],
  ]) {
    await menuCommand(page, "Help", row);
    const address = dialog.getByRole(
      "textbox",
      exact("Official document address"),
    );
    assert.equal(await address.inputValue(), "https://genyxo.com" + path);
    assert.equal(await address.getAttribute("readonly"), "");
    await button(dialog, "Copy official link").click();
    assert.equal(
      await page.evaluate(() => window.desktopQaClipboard.at(-1)),
      "https://genyxo.com" + path,
    );
    assert.equal(page.url(), origin);
    await dismiss(page, dialog);
  }

  await menuCommand(page, "Help", "Check for Updates…");
  await page.getByRole("dialog", exact("Update status")).waitFor();
  const noUpdatesConfigured = dialog.getByText(
    "No signed update channel is configured for this build.",
    { exact: true },
  );
  await noUpdatesConfigured.waitFor();
  await button(dialog, "Refresh local status").click();
  await noUpdatesConfigured.waitFor();
  assert.equal(
    await dialog.getByText(/(?:you(?:'| a)re|is) up to date/i).count(),
    0,
  );
  await dismiss(page, dialog);
}
