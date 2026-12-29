// Ephemeral Browser Pool: one isolated Chromium process per session with hard TTL,
// zero shared cookies/cache/GPU process between tenants, and mandatory egress proxy.
import { createEgressProxy, proxyPassword, PROXY_USER } from "./egress-proxy.mjs";

export const DEFAULT_MAX_SESSIONS = 6;
export const DEFAULT_MAX_PER_TENANT = 2;
export const DEFAULT_IDLE_MS = 5 * 60 * 1000;
export const DEFAULT_HARD_TTL_MS = 10 * 60 * 1000;
export const NAV_TIMEOUT = 25_000;

export const ISOLATED_CHROMIUM_ARGS = [
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--disable-gpu-compositing",
  "--disable-software-rasterizer",
  "--disable-background-networking",
  "--disable-sync",
  "--no-first-run",
  "--disk-cache-size=0",
  "--media-cache-size=0",
  "--incognito",
];

export class EphemeralBrowserPool {
  constructor({
    launcher,
    allowedFn,
    maxSessions = DEFAULT_MAX_SESSIONS,
    maxPerTenant = DEFAULT_MAX_PER_TENANT,
    idleMs = DEFAULT_IDLE_MS,
    hardTtlMs = DEFAULT_HARD_TTL_MS,
    egressProxyUrl = process.env.EGRESS_PROXY_URL || "",
    egressProxyRequired = process.env.EGRESS_PROXY_REQUIRED === "true",
    createLocalProxy = createEgressProxy,
    nowFn = () => Date.now(),
  }) {
    this.launcher = launcher;
    this.allowedFn = allowedFn;
    this.maxSessions = maxSessions;
    this.maxPerTenant = maxPerTenant;
    this.starting = 0;
    this.idleMs = idleMs;
    this.hardTtlMs = hardTtlMs;
    this.egressProxyUrl = egressProxyUrl.trim();
    this.egressProxyRequired = egressProxyRequired;
    this.createLocalProxy = createLocalProxy;
    this.nowFn = nowFn;
    this.sessions = new Map();
    this._localProxy = null;
  }

  async resolveProxyUrl() {
    if (this.egressProxyUrl) {
      return this.egressProxyUrl;
    }
    if (this.egressProxyRequired) {
      throw Object.assign(
        new Error("EGRESS_PROXY_URL is required in isolated mode; refusing direct egress"),
        { status: 503 },
      );
    }
    if (!this._localProxy) {
      this._localProxy = await this.createLocalProxy();
    }
    return this._localProxy.url;
  }

  isExpired(entry, now = this.nowFn()) {
    return now - entry.createdAt > this.hardTtlMs || now - entry.used > this.idleMs;
  }

  async acquire(key, { tenantId = "" } = {}) {
    const now = this.nowFn();
    let entry = this.sessions.get(key);

    if (entry && this.isExpired(entry, now)) {
      await this.close(key);
      entry = undefined;
    }

    if (entry) {
      if (entry.tenantId && tenantId && entry.tenantId !== tenantId) {
        throw Object.assign(new Error("Session belongs to a different tenant"), { status: 403 });
      }
      entry.used = now;
      return entry;
    }

    await this.reapExpired();
    const own = [...this.sessions.entries()]
      .filter(([, item]) => item.tenantId === String(tenantId || ""))
      .sort((a, b) => a[1].used - b[1].used);
    if (own.length >= this.maxPerTenant) await this.close(own[0][0]);
    if (this.sessions.size + this.starting >= this.maxSessions)
      throw Object.assign(new Error("All browsers are busy, try again in a minute"), { status: 429 });
    this.starting += 1;
    try {
      return await this.start(key, tenantId, now);
    } finally {
      this.starting -= 1;
    }
  }

  async start(key, tenantId, now) {
    const proxyUrl = await this.resolveProxyUrl();
    // Launch a dedicated, ephemeral Chromium process per session (no shared GPU/cache/cookies).
    const browser = await this.launcher.launch({
      args: [...ISOLATED_CHROMIUM_ARGS],
      proxy: {
        server: proxyUrl,
        ...(this.egressProxyUrl && proxyPassword() ? { username: PROXY_USER, password: proxyPassword() } : {}),
      },
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 860 },
      locale: "en-US",
      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 GenyxoAgent/1.0",
      acceptDownloads: false,
      serviceWorkers: "block",
    });

    if (this.allowedFn) {
      await context.route("**/*", async (route) => {
        if (await this.allowedFn(route.request().url())) return route.continue();
        return route.abort("blockedbyclient");
      });
    }

    const page = await context.newPage();
    page.setDefaultTimeout(NAV_TIMEOUT);

    const entry = {
      key,
      tenantId: String(tenantId || ""),
      browser,
      context,
      page,
      createdAt: now,
      used: now,
      expiresAt: now + this.hardTtlMs,
    };
    this.sessions.set(key, entry);
    return entry;
  }

  async close(key) {
    const entry = this.sessions.get(key);
    this.sessions.delete(key);
    if (!entry) return;
    await entry.context?.close?.().catch(() => {});
    await entry.browser?.close?.().catch(() => {});
  }

  async reapExpired() {
    const now = this.nowFn();
    const expiredKeys = [];
    for (const [key, entry] of this.sessions) {
      if (this.isExpired(entry, now)) {
        expiredKeys.push(key);
      }
    }
    await Promise.all(expiredKeys.map((key) => this.close(key)));
    return expiredKeys.length;
  }

  async closeAll() {
    const keys = [...this.sessions.keys()];
    await Promise.all(keys.map((key) => this.close(key)));
    if (this._localProxy) {
      await this._localProxy.close().catch(() => {});
      this._localProxy = null;
    }
  }

  stats() {
    return {
      sessions: this.sessions.size,
      maxSessions: this.maxSessions,
      hardTtlMs: this.hardTtlMs,
      idleMs: this.idleMs,
      externalEgressProxy: Boolean(this.egressProxyUrl),
    };
  }
}
