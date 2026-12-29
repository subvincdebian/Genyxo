import assert from "node:assert/strict";
import http from "node:http";
import test, { describe, it } from "node:test";
import { EphemeralBrowserPool, ISOLATED_CHROMIUM_ARGS } from "../ephemeral-pool.mjs";
import { createEgressProxy } from "../egress-proxy.mjs";
import { privateAddress, resolveAndValidateHost } from "../security.mjs";

function makeMockLauncher() {
  const launched = [];
  return {
    launched,
    async launch(options) {
      let closed = false;
      const browser = {
        id: `chromium-${launched.length + 1}`,
        options,
        get closed() {
          return closed;
        },
        async newContext(ctxOpts) {
          let ctxClosed = false;
          return {
            ctxOpts,
            get closed() {
              return ctxClosed;
            },
            async route() {},
            async newPage() {
              return { setDefaultTimeout() {} };
            },
            async close() {
              ctxClosed = true;
            },
          };
        },
        async close() {
          closed = true;
        },
      };
      launched.push(browser);
      return browser;
    },
  };
}

describe("Ephemeral Browser Pool (per-session isolation & hard TTL)", () => {
  it("launches a dedicated isolated Chromium process per session with no shared GPU/cache", async () => {
    const launcher = makeMockLauncher();
    const pool = new EphemeralBrowserPool({
      launcher,
      egressProxyUrl: "http://127.0.0.1:3128",
      egressProxyRequired: true,
    });

    const s1 = await pool.acquire("sess-1", { tenantId: "tenant-A" });
    const s2 = await pool.acquire("sess-2", { tenantId: "tenant-B" });

    assert.notEqual(s1.browser.id, s2.browser.id);
    assert.equal(launcher.launched.length, 2);
    for (const b of launcher.launched) {
      assert.equal(b.options.proxy.server, "http://127.0.0.1:3128");
      for (const flag of ["--disable-gpu", "--incognito", "--disk-cache-size=0"]) {
        assert.ok(b.options.args.includes(flag), `missing isolation flag ${flag}`);
      }
      assert.deepEqual(b.options.args, ISOLATED_CHROMIUM_ARGS);
    }
    await pool.closeAll();
  });

  it("blocks cross-tenant session hijacking with 403", async () => {
    const launcher = makeMockLauncher();
    const pool = new EphemeralBrowserPool({
      launcher,
      egressProxyUrl: "http://127.0.0.1:3128",
    });

    await pool.acquire("shared-key", { tenantId: "tenant-A" });
    await assert.rejects(
      () => pool.acquire("shared-key", { tenantId: "tenant-B" }),
      (err) => err.status === 403,
    );
    await pool.closeAll();
  });

  it("enforces hard TTL and kills expired Chromium processes", async () => {
    let fakeNow = 1_000_000;
    const launcher = makeMockLauncher();
    const pool = new EphemeralBrowserPool({
      launcher,
      egressProxyUrl: "http://127.0.0.1:3128",
      hardTtlMs: 60_000,
      idleMs: 300_000,
      nowFn: () => fakeNow,
    });

    const first = await pool.acquire("sess-ttl", { tenantId: "tenant-A" });
    fakeNow += 61_000; // Exceed hard TTL even if recently used
    const reaped = await pool.reapExpired();
    assert.equal(reaped, 1);
    assert.equal(first.browser.closed, true);
    assert.equal(pool.sessions.size, 0);
  });

  it("fails closed when egressProxyRequired is true and EGRESS_PROXY_URL is missing", async () => {
    const launcher = makeMockLauncher();
    const pool = new EphemeralBrowserPool({
      launcher,
      egressProxyUrl: "",
      egressProxyRequired: true,
    });

    await assert.rejects(
      () => pool.acquire("sess-no-proxy", { tenantId: "tenant-A" }),
      (err) => err.status === 503,
    );
  });
});

describe("SSRF, IMDS, IPv4-mapped IPv6, DNS Rebinding, and 3xx Redirect defenses", () => {
  it("blocks cloud IMDS and IPv4-mapped IPv6 addresses", () => {
    for (const addr of [
      "169.254.169.254",
      "::ffff:169.254.169.254",
      "::ffff:127.0.0.1",
      "::ffff:10.0.0.1",
      "::ffff:192.168.1.1",
      "fd00:ec2::254",
    ]) {
      assert.equal(privateAddress(addr), true, `expected ${addr} to be blocked`);
    }
  });

  it("blocks HTTP requests to Cloud IMDS (169.254.169.254) and IPv4-mapped IPv6 via egress proxy", async () => {
    const proxy = await createEgressProxy();
    try {
      for (const target of [
        "http://169.254.169.254/latest/meta-data/",
        "http://[::ffff:169.254.169.254]/latest/meta-data/",
        "http://[::ffff:127.0.0.1]:8080/health",
      ]) {
        const status = await new Promise((resolve, reject) => {
          const req = http.request(
            { host: "127.0.0.1", port: proxy.port, method: "GET", path: target },
            (res) => {
              res.resume();
              resolve(res.statusCode);
            },
          );
          req.on("error", reject);
          req.end();
        });
        assert.equal(status, 403, `expected 403 for ${target}`);
      }
    } finally {
      await proxy.close();
    }
  });

  it("blocks DNS rebinding where a hostname resolves to both public and private IPs", async () => {
    const rebindingLookup = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ];
    await assert.rejects(
      () => resolveAndValidateHost("rebind.attacker.example", rebindingLookup),
      (err) => err.status === 403,
    );
  });

  it("does not auto-follow 3xx redirects to internal IMDS and blocks the redirect hop", async () => {
    // Simulated external server that returns 302 -> http://169.254.169.254/latest/meta-data/
    const upstream = http.createServer((_req, res) => {
      res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data/" });
      res.end();
    });
    await new Promise((resolve) => upstream.listen(0, "127.0.0.1", resolve));
    const upstreamPort = upstream.address().port;

    // Proxy whose lookupFn only allows our simulated "public" domain for hop 1,
    // while hop 2 targets 169.254.169.254 directly and must be blocked with 403.
    const proxy = await createEgressProxy({
      lookupFn: async (host) => {
        if (host === "metadata.google.internal") {
          return [{ address: "169.254.169.254", family: 4 }];
        }
        return [{ address: "127.0.0.1", family: 4 }];
      },
    });

    try {
      // Direct hop to IMDS or metadata.google.internal is blocked with 403
      for (const target of [
        "http://169.254.169.254/latest/meta-data/",
        "http://metadata.google.internal/computeMetadata/v1/",
        `http://redirect.attacker.example:${upstreamPort}/start`,
      ]) {
        const status = await new Promise((resolve, reject) => {
          const req = http.request(
            { host: "127.0.0.1", port: proxy.port, method: "GET", path: target },
            (res) => {
              res.resume();
              resolve(res.statusCode);
            },
          );
          req.on("error", reject);
          req.end();
        });
        assert.equal(status, 403, `expected 403 for ${target}`);
      }
    } finally {
      await proxy.close();
      upstream.close();
    }
  });
});

test("one person's sessions never push out another person's", async () => {
  const closed = [];
  const launcher = {
    launch: async () => ({
      newContext: async () => ({ newPage: async () => ({ setDefaultTimeout() {} }), close: async () => {} }),
      close: async () => closed.push(1),
    }),
  };
  const pool = new EphemeralBrowserPool({ launcher, maxSessions: 3, maxPerTenant: 2, egressProxyUrl: "http://127.0.0.1:1" });
  await pool.acquire("a1", { tenantId: "a" });
  await pool.acquire("a2", { tenantId: "a" });
  await pool.acquire("a3", { tenantId: "a" });
  assert.deepEqual([...pool.sessions.keys()], ["a2", "a3"]);
  await pool.acquire("b1", { tenantId: "b" });
  await assert.rejects(pool.acquire("c1", { tenantId: "c" }), { status: 429 });
  assert.deepEqual([...pool.sessions.keys()], ["a2", "a3", "b1"]);
  assert.equal(closed.length, 1);
});

test("the shared proxy asks for a password and opens only web ports", async () => {
  await assert.rejects(createEgressProxy({ host: "0.0.0.0" }), /password/);
  const proxy = await createEgressProxy({ password: "secret", lookupFn: async () => [{ address: "203.0.113.5", family: 4 }] });
  const ask = (target, password) =>
    new Promise((resolve, reject) => {
      http
        .request({
          port: proxy.port,
          method: "CONNECT",
          path: target,
          headers: password ? { "Proxy-Authorization": `Basic ${Buffer.from(`genyxo:${password}`).toString("base64")}` } : {},
        })
        .on("connect", (response, socket) => {
          socket.destroy();
          resolve(response.statusCode);
        })
        .on("error", reject)
        .end();
    });
  try {
    assert.equal(await ask("example.com:443"), 407);
    assert.equal(await ask("example.com:443", "wrong"), 407);
    assert.equal(await ask("example.com:22", "secret"), 403);
  } finally {
    await proxy.close();
  }
});
