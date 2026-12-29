export const SAFE_KEYS = [
  "Escape",
  "Tab",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "PageUp",
  "PageDown",
  "Home",
  "End",
];

const refuse = (message) => Object.assign(new Error(message), { status: 400 });

export async function scrollPage(page, direction) {
  if (!["up", "down", "top", "bottom"].includes(direction)) throw refuse("Scroll up, down, top or bottom");
  await page.evaluate((way) => {
    const root = document.scrollingElement || document.documentElement;
    const step = Math.round(window.innerHeight * 0.85);
    const top =
      way === "top" ? 0 : way === "bottom" ? root.scrollHeight : root.scrollTop + (way === "down" ? step : -step);
    root.scrollTo({ top, behavior: "instant" });
  }, direction);
}

export async function pressKey(entry, key, locator) {
  if (!SAFE_KEYS.includes(key))
    throw refuse(`Only these keys can be pressed: ${SAFE_KEYS.join(", ")}. Click a button to submit.`);
  if (locator) await locator.focus({ timeout: 10_000 });
  if (/^(?:Arrow|Page|Home|End)/.test(key)) entry.entered = true;
  await entry.page.keyboard.press(key);
}
