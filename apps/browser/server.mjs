// Genyxo agent browser: a headless Chromium the chat agent drives one step at
// a time (open, read, scroll, press, click, type, select). Each chat gets its own session.
// All outbound traffic is routed through an IP-pinning egress proxy that
// resolves DNS once and blocks private, loopback, link-local, CGNAT, and
// reserved addresses (closing DNS rebinding and 3xx redirect SSRF).
// Only the backend, holding BROWSER_TOKEN, can call it.
import http from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chromium } from "playwright";
import { EphemeralBrowserPool, NAV_TIMEOUT } from "./ephemeral-pool.mjs";
import { pressKey, scrollPage } from "./moves.mjs";
import { createSessionQueue } from "./session-queue.mjs";
import {
  createConfirmToken,
  evaluateRisk,
  fingerprintElement,
  isSecretField,
  originOf,
  resolveAndValidateHost,
  verifyConfirmToken,
} from "./security.mjs";

const TOKEN = process.env.BROWSER_TOKEN || "";
const CONFIRM_SECRET = process.env.BROWSER_CONFIRM_SECRET || randomBytes(32).toString("hex");
const PORT = Number(process.env.PORT || 8090);
const MAX_SESSIONS = Number(process.env.BROWSER_SESSIONS || 6);
const IDLE_MS = Number(process.env.BROWSER_IDLE_MS || 5 * 60 * 1000);
const HARD_TTL_MS = Number(process.env.BROWSER_SESSION_TTL_MS || 10 * 60 * 1000);

async function allowed(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }
  if (url.protocol === "data:" || url.protocol === "blob:" || url.protocol === "about:") return true;
  if (!/^https?:$/.test(url.protocol)) return false;
  try {
    await resolveAndValidateHost(url.hostname);
    return true;
  } catch {
    return false;
  }
}

const pool = new EphemeralBrowserPool({
  launcher: chromium,
  allowedFn: allowed,
  maxSessions: MAX_SESSIONS,
  idleMs: IDLE_MS,
  hardTtlMs: HARD_TTL_MS,
});

const queue = createSessionQueue();

async function session(key, tenantId = "") {
  return pool.acquire(key, { tenantId });
}

async function close(key) {
  return pool.close(key);
}

setInterval(() => {
  void pool.reapExpired();
}, 30_000).unref();

/** Readable text and numbered interactive elements of the current page. */
async function snapshot(page, fromView = false) {
  const data = await page.evaluate((below) => {
    const visible = (el) => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return (!below || rect.bottom > 0) && rect.width > 2 && rect.height > 2 && style.visibility !== "hidden" && style.display !== "none";
    };
    document.querySelectorAll("[data-genyxo-ref]").forEach((el) => el.removeAttribute("data-genyxo-ref"));
    const items = [];
    const nodes = document.querySelectorAll("a[href], button, input:not([type=hidden]), textarea, select, [role=button], [role=link], [role=checkbox], [role=tab], [contenteditable=true]");
    for (const el of nodes) {
      if (items.length >= 120 || !visible(el)) continue;
      const ref = String(items.length + 1);
      el.setAttribute("data-genyxo-ref", ref);
      const tag = el.tagName.toLowerCase();
      const label =
        el.getAttribute("aria-label") ||
        (el.labels && el.labels[0] && el.labels[0].innerText) ||
        el.getAttribute("placeholder") ||
        el.getAttribute("title") ||
        el.innerText ||
        el.getAttribute("value") ||
        el.getAttribute("name") ||
        "";
      items.push({
        ref,
        kind: tag === "a" ? "link" : tag === "select" ? "select" : tag === "textarea" || el.isContentEditable ? "textbox" : tag === "input" ? `input:${el.type || "text"}` : el.getAttribute("role") || tag,
        label: label.replace(/\s+/g, " ").trim().slice(0, 100),
        value: "value" in el && el.type !== "password" ? String(el.value || "").slice(0, 80) : undefined,
        href: tag === "a" ? el.href.slice(0, 200) : undefined,
        options: tag === "select" ? [...el.options].slice(0, 15).map((option) => option.text.trim()) : undefined,
      });
    }
    const main = document.querySelector("main, article, [role=main]") || document.body;
    if (below) {
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      const lines = [];
      let length = 0;
      while (length < 7000 && walker.nextNode()) {
        const line = walker.currentNode.textContent.replace(/\s+/g, " ").trim();
        const parent = walker.currentNode.parentElement;
        if (!line || !parent || /^(?:SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(parent.tagName) || !visible(parent)) continue;
        lines.push(line);
        length += line.length + 1;
      }
      return { title: document.title, text: lines.join("\n").slice(0, 7000), items };
    }
    return { title: document.title, text: (main.innerText || "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 7000), items };
  }, fromView);
  return { url: page.url(), ...data };
}

async function element(page, ref) {
  const locator = page.locator(`[data-genyxo-ref="${String(ref).replace(/[^0-9]/g, "")}"]`).first();
  if (!(await locator.count())) throw Object.assign(new Error("That element is no longer on the page; take a new snapshot"), { status: 409 });
  return locator;
}

/**
 * Extract raw element metadata from the page and evaluate risk strictly in Node.js.
 */
async function inspectElement(locator, ref, entered = false) {
  const meta = await locator.evaluate((el) => ({
    tagName: el.tagName || "",
    type: el.getAttribute("type") || "",
    text: el.innerText || "",
    value: el.getAttribute("value") || "",
    ariaLabel: el.getAttribute("aria-label") || "",
    name: el.getAttribute("name") || "",
    id: el.getAttribute("id") || "",
    inForm: Boolean(el.closest("form")),
    href: el.tagName === "A" ? el.href : "",
    title: el.getAttribute("title") || "",
  }));
  const fullMeta = { ref: String(ref ?? ""), ...meta, ariaLabel: meta.ariaLabel || meta.title, entered };
  return {
    meta: fullMeta,
    risk: evaluateRisk(fullMeta),
    fingerprint: fingerprintElement(fullMeta),
  };
}

async function inspectField(locator) {
  return locator.evaluate((el) => ({
    type: el.getAttribute("type") || "",
    autocomplete: el.getAttribute("autocomplete") || "",
    name: el.getAttribute("name") || "",
    id: el.id || "",
    ariaLabel: el.getAttribute("aria-label") || "",
    placeholder: el.getAttribute("placeholder") || "",
    label: (el.labels && el.labels[0] && el.labels[0].innerText) || "",
  }));
}

const siteOf = (url) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

async function settle(page) {
  await page.waitForLoadState("domcontentloaded", { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(600);
}

const actions = {
  async open(entry, body) {
    const { page } = entry;
    entry.entered = false;
    const url = String(body.url || "");
    if (!(await allowed(url))) throw Object.assign(new Error("This address is not allowed"), { status: 400 });
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT });
    await settle(page);
    return snapshot(page);
  },
  async snapshot({ page }) {
    return snapshot(page);
  },
  async back({ page }) {
    await page.goBack({ timeout: NAV_TIMEOUT }).catch(() => {});
    await settle(page);
    return snapshot(page);
  },
  async scroll({ page }, body) {
    await scrollPage(page, String(body.direction || "down"));
    await page.waitForTimeout(400);
    return snapshot(page, true);
  },
  async press(entry, body) {
    const { page } = entry;
    const locator = body.ref ? await element(page, body.ref) : null;
    await pressKey(entry, String(body.key || ""), locator);
    await settle(page);
    return snapshot(page, true);
  },
  async field({ page }, body) {
    const meta = await inspectField(await element(page, body.ref));
    return {
      url: page.url(),
      secret: isSecretField(meta),
      label: String(meta.label || meta.ariaLabel || meta.placeholder || meta.name).trim().slice(0, 100),
    };
  },
  async click(entry, body, context) {
    const { key, page } = entry;
    const locator = await element(page, body.ref);
    const { meta, risk, fingerprint } = await inspectElement(locator, body.ref, Boolean(entry.entered));
    if (risk) {
      const url = page.url();
      const origin = originOf(url);
      const userId = String(context.userId || "").trim();
      const binding = { sessionKey: key, userId, url, origin, fingerprint };

      if (body.confirmToken) {
        const valid = verifyConfirmToken(body.confirmToken, binding, CONFIRM_SECRET);
        if (!valid) {
          throw Object.assign(new Error("Confirmation token is invalid or expired"), { status: 403 });
        }
      } else {
        const confirmToken = createConfirmToken(binding, CONFIRM_SECRET);
        const label = String(meta.text || meta.ariaLabel || meta.value).replace(/\s+/g, " ").trim().slice(0, 100);
        return { needsConfirmation: true, reason: risk, label, url, origin, fingerprint, confirmToken };
      }
    }
    await locator.click({ timeout: 10_000 });
    entry.entered = false;
    await settle(page);
    return snapshot(page);
  },
  async type(entry, body) {
    const { page } = entry;
    const locator = await element(page, body.ref);
    if (isSecretField(await inspectField(locator)))
      throw Object.assign(new Error("Secrets are never typed by the agent"), { status: 403 });
    if (body.site && body.site !== siteOf(page.url()))
      throw Object.assign(new Error("The page has changed since this was confirmed"), { status: 409 });
    entry.entered = true;
    await locator.fill(String(body.text ?? "").slice(0, 5000), { timeout: 10_000 });
    return { ok: true, url: page.url() };
  },
  async select(entry, body) {
    const { page } = entry;
    entry.entered = true;
    const locator = await element(page, body.ref);
    await locator.selectOption({ label: String(body.option || "") }).catch(() => locator.selectOption(String(body.option || "")));
    return { ok: true, url: page.url() };
  },
  async check(entry, body) {
    const { page } = entry;
    entry.entered = true;
    const locator = await element(page, body.ref);
    await locator.setChecked(body.checked !== false, { timeout: 10_000 });
    return { ok: true, url: page.url() };
  },
  async screenshot({ page }) {
    const image = await page.screenshot({ type: "jpeg", quality: 60, fullPage: false });
    return { url: page.url(), image: image.toString("base64") };
  },
};

function authorized(request) {
  const supplied = Buffer.from(String(request.headers.authorization || "").replace(/^Bearer /, ""));
  const expected = Buffer.from(TOKEN);
  return TOKEN && supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function reply(response, status, body) {
  const data = JSON.stringify(body);
  response.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) });
  response.end(data);
}

http
  .createServer(async (request, response) => {
    if (request.method === "GET" && request.url === "/health") return reply(response, 200, { ok: true, ...pool.stats() });
    if (!authorized(request)) return reply(response, 401, { error: "Unauthorized" });
    const match = /^\/session\/([\w:-]{1,80})\/(\w+)$/.exec(request.url || "");
    if (!match) return reply(response, 404, { error: "Not found" });
    const [, key, action] = match;
    if (request.method === "DELETE" || action === "close") {
      await close(key);
      return reply(response, 200, { ok: true });
    }
    const handler = actions[action];
    if (!handler || request.method !== "POST") return reply(response, 404, { error: "Unknown action" });
    let body = {};
    try {
      let raw = "";
      for await (const chunk of request) {
        raw += chunk;
        if (raw.length > 100_000) throw Object.assign(new Error("Request too large"), { status: 413 });
      }
      body = raw ? JSON.parse(raw) : {};
      const userId = String(request.headers["x-user-id"] || "").trim();
      const tenantId = String(request.headers["x-tenant-id"] || userId).trim();
      const result = await queue.run(key, async () => handler(await session(key, tenantId), body, { userId, tenantId }));
      return reply(response, 200, result);
    } catch (error) {
      const message = String(error?.message || "Browser error").split("\n")[0].slice(0, 300);
      return reply(response, error?.status || 500, { error: /Timeout/i.test(message) ? "The page did not respond in time" : message });
    }
  })
  .listen(PORT, () => console.log(`agent browser on ${PORT}`));
