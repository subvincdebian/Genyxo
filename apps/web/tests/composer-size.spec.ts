import { expect, test } from "@playwright/test";
import { mockApi } from "./fixtures";

test("dictation grows the composer, keeps long drafts scrollable and shrinks after editing", async ({ page }) => {
  await mockApi(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", { value: {
      enumerateDevices: async () => [],
      getUserMedia: async () => {
        const audio = new AudioContext();
        const tone = audio.createOscillator();
        const output = audio.createMediaStreamDestination();
        tone.connect(output);
        tone.start();
        return output.stream;
      },
    } });
  });
  const transcript = "Summarize the feedback from our last release and outline the next steps for the team. Include a short checklist for testing the new interface on desktop and mobile.";
  await page.route("**/api/chat/voice/transcribe", route => route.fulfill({ json: { text: transcript } }));
  await page.goto("/chat");
  const field = page.locator("#userInput");
  await expect(field).toBeEnabled();
  const initial = await field.evaluate(el => el.clientHeight);
  await page.locator("#voiceBtn").click();
  const finish = page.getByRole("button", { name: "Finish dictation (Enter)" });
  await expect(finish).toBeEnabled();
  await expect(page.locator("#chatForm time")).toHaveText(/0:0[1-9]/);
  await finish.click();
  await expect(field).toHaveValue(transcript);
  await expect(page.locator("#sendBtn")).toBeVisible();
  await expect.poll(() => field.evaluate(el => el.clientHeight)).toBeGreaterThan(initial);
  await expect.poll(() => field.evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0);
  await field.fill(transcript.repeat(15));
  await expect.poll(() => field.evaluate(el => el.clientHeight)).toBe(144);
  await page.locator(".gx-expand-btn").click();
  await expect.poll(() => field.evaluate(el => el.clientHeight)).toBeGreaterThan(200);
  await field.fill("Short");
  await expect.poll(() => field.evaluate(el => el.clientHeight)).toBe(initial);
  await expect(page.locator("#chatForm")).not.toHaveClass(/is-multiline|is-expanded/);
});
