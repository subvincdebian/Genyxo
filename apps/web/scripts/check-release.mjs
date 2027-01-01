// Public, read-only checks. Never take a URL or credentials from a deployment event.
import { chromium, webkit } from "@playwright/test";

const local = process.argv.includes("--local");
const origin = local ? "http://127.0.0.1:3001" : "https://genyxo.com";
const backend = local ? "http://127.0.0.1:3000" : origin;
const core = [
  "/", "/sign-in", "/chat", "/profile", "/checkout?pack=2",
  "/notifications", "/models", "/pricing", "/support",
];
const other = [
  "/projects", "/library", "/scheduled", "/plugins", "/agents", "/maps",
  "/policies/faq", "/policies/privacy-policy", "/policies/terms-of-service",
  "/policies/refund-policy", "/download", "/changelog",
];

function report(label, issues) {
  if (issues.size) {
    process.exitCode = 1;
    console.error("FAIL", label, [...issues].join(", "));
  } else {
    console.log("OK", label);
  }
}

for (const path of ["/health/liveness", "/health/readiness"]) {
  const issues = new Set();
  try {
    const response = await fetch(backend + path, { signal: AbortSignal.timeout(15000) });
    if (!response.ok || (await response.json()).status !== "ok")
      issues.add("unhealthy HTTP " + response.status);
  } catch {
    issues.add("unreachable or invalid JSON");
  }
  report(path, issues);
}

async function check(context, path, name) {
  const page = await context.newPage();
  const issues = new Set();
  let documents = 0;
  let methods = false;
  page.on("pageerror", () => issues.add("uncaught exception"));
  page.on("console", (message) => {
    if (message.type() === "error") issues.add("console.error");
    if (message.type() === "warning" && /preload|Permissions-Policy|interactive-widget/i.test(message.text()))
      issues.add("resource or policy warning");
  });
  page.on("response", (response) => {
    const request = response.request();
    if (request.resourceType() === "document" && response.frame() === page.mainFrame() && response.ok())
      documents++;
    const url = new URL(response.url());
    if (response.status() >= 400)
      issues.add(response.status() + " " + request.resourceType() + " " + url.pathname);
    if (url.pathname === "/api/payment/methods" && response.ok()) methods = true;
  });
  page.on("requestfailed", (request) => {
    // Cancelled speculative preloads or a superseded fetch are not HTTP failures.
    if (!/abort|cancel/i.test(request.failure()?.errorText ?? ""))
      issues.add("network failure " + request.resourceType());
  });
  try {
    const response = await page.goto(origin + path, { waitUntil: "load", timeout: 35000 });
    if (!response?.ok() || new URL(page.url()).origin !== origin ||
        new URL(page.url()).pathname !== path.split("?")[0]) issues.add("unexpected destination");
    const selector = {
      "/": 'a[href="/chat"]',
      "/sign-in": 'input[type="email"]',
      "/chat": "#userInput",
      "/checkout?pack=2": "button",
    }[path] ?? 'main, [role="main"], #userInput';
    await page.locator(selector).first().waitFor({ state: "attached", timeout: 8000 });
    if (["/", "/models", "/pricing"].includes(path)) {
      // Trigger lazy images even when their rows start below the fold.
      for (let index = 0; index < 40; index++) {
        const end = await page.evaluate((step) => {
          const top = step * innerHeight * 0.8;
          window.scrollTo({ top, behavior: "instant" });
          return top + innerHeight >= document.documentElement.scrollHeight;
        }, index);
        await page.waitForTimeout(180);
        if (end) break;
      }
    }
    // Include hydration, late console diagnostics and accidental reload loops.
    await page.waitForTimeout(core.includes(path) ? 3500 : 1400);
    if (documents !== 1) issues.add("unexpected document count " + documents);
    if (path.startsWith("/checkout") && !methods) issues.add("payment methods missing");
    const result = await page.evaluate(() => {
      const text = document.body.innerText.trim();
      return {
        blank: !text || !document.querySelector("button, a[href], input, textarea"),
        error: /unknown column|application error|internal server error|this page did not load|this page does not exist|failed to load workspace/i.test(text),
        images: [...document.images].some((img) =>
          img.src && img.getBoundingClientRect().width > 0 &&
          (img.complete ? !img.naturalWidth : img.getBoundingClientRect().top < innerHeight && img.getBoundingClientRect().bottom > 0)),
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
      };
    });
    for (const [key, failed] of Object.entries(result)) if (failed) issues.add(key);
  } catch (error) {
    issues.add("navigation or rendering " + error.name);
  } finally {
    await page.close();
  }
  report(name + " " + path, issues);
}

for (const [engine, mobile] of [[chromium, false], [webkit, true]]) {
  const browser = await engine.launch();
  try {
    const context = await browser.newContext({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      isMobile: mobile, hasTouch: mobile, locale: "en-US", serviceWorkers: "block",
    });
    for (const path of mobile ? core : [...core, ...other])
      await check(context, path, engine.name());
  } finally {
    await browser.close();
  }
}
