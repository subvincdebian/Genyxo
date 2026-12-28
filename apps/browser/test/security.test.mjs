import { describe, it } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import net from "node:net";
import {
  createConfirmToken,
  evaluateRisk,
  fingerprintElement,
  isSecretField,
  originOf,
  privateAddress,
  resolveAndValidateHost,
  verifyConfirmToken,
} from "../security.mjs";
import { createEgressProxy } from "../egress-proxy.mjs";

describe("privateAddress (fail-closed + ipaddr.js)", () => {
  it("blocks IPv4 private, loopback, link-local, CGNAT, multicast, broadcast, unspecified, reserved", () => {
    const blocked = [
      "127.0.0.1",
      "127.255.255.254",
      "10.0.0.1",
      "172.16.0.1",
      "172.31.255.255",
      "192.168.1.1",
      "169.254.169.254", // AWS/GCP metadata link-local
      "100.64.0.1",      // CGNAT
      "100.127.255.254", // CGNAT
      "0.0.0.0",         // unspecified
      "255.255.255.255", // broadcast
      "224.0.0.1",       // multicast
      "240.0.0.1",       // reserved
      "192.0.2.1",       // TEST-NET-1 reserved
    ];
    for (const ip of blocked) {
      assert.equal(privateAddress(ip), true, `Expected ${ip} to be blocked`);
    }
  });

  it("allows globally routable IPv4 unicast addresses", () => {
    const allowed = ["1.1.1.1", "8.8.8.8", "93.184.216.34", "172.32.0.1", "100.128.0.1"];
    for (const ip of allowed) {
      assert.equal(privateAddress(ip), false, `Expected ${ip} to be allowed`);
    }
  });

  it("blocks IPv6 loopback, unspecified, unique-local, link-local, multicast, NAT64, 6to4", () => {
    const blocked = [
      "::1",
      "::",
      "fc00::1",
      "fd12:3456:789a::1",
      "fe80::1",
      "ff02::1",
      "64:ff9b::127.0.0.1",
      "2002:7f00:0001::",
    ];
    for (const ip of blocked) {
      assert.equal(privateAddress(ip), true, `Expected ${ip} to be blocked`);
    }
  });

  it("handles IPv4-mapped IPv6 addresses properly", () => {
    assert.equal(privateAddress("::ffff:127.0.0.1"), true);
    assert.equal(privateAddress("::ffff:10.0.0.1"), true);
    assert.equal(privateAddress("::ffff:169.254.169.254"), true);
    assert.equal(privateAddress("::ffff:100.64.0.1"), true);
    assert.equal(privateAddress("::ffff:8.8.8.8"), false);
  });

  it("allows globally routable IPv6 unicast addresses", () => {
    assert.equal(privateAddress("2606:2800:220:1:248:1893:25c8:1946"), false);
    assert.equal(privateAddress("2001:4860:4860::8888"), false);
  });

  it("fails closed on unparseable, empty, non-string, or zone-ID inputs", () => {
    const invalid = ["", "   ", null, undefined, 123, "not-an-ip", "fe80::1%eth0", "0177.0.0.1", "2130706433", "127.1"];
    for (const val of invalid) {
      assert.equal(privateAddress(val), true, `Expected ${String(val)} to fail closed`);
    }
  });
});

describe("resolveAndValidateHost", () => {
  it("blocks single-label internal service names", async () => {
    await assert.rejects(() => resolveAndValidateHost("localhost"), { status: 403 });
    await assert.rejects(() => resolveAndValidateHost("mysql"), { status: 403 });
    await assert.rejects(() => resolveAndValidateHost("app"), { status: 403 });
  });

  it("rejects host if ANY resolved DNS record is private (DNS rebinding / multi-A defense)", async () => {
    const mixedLookup = async () => [
      { address: "93.184.216.34", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ];
    await assert.rejects(() => resolveAndValidateHost("rebind.example.com", mixedLookup), { status: 403 });
  });

  it("returns pinned public IP when all DNS records are public", async () => {
    const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
    const pinned = await resolveAndValidateHost("example.com", publicLookup);
    assert.equal(pinned.ip, "93.184.216.34");
    assert.equal(pinned.family, 4);
  });
});

describe("egress proxy with IP-pinning", () => {
  it("blocks HTTP requests to private IPs with 403", async () => {
    const proxy = await createEgressProxy({
      lookupFn: async () => [{ address: "127.0.0.1", family: 4 }],
    });
    try {
      const status = await new Promise((resolve, reject) => {
        const req = http.request(
          {
            host: "127.0.0.1",
            port: proxy.port,
            method: "GET",
            path: "http://internal.example.com/secret",
          },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          },
        );
        req.on("error", reject);
        req.end();
      });
      assert.equal(status, 403);
    } finally {
      await proxy.close();
    }
  });

  it("blocks HTTPS CONNECT tunnels to private IPs with 403", async () => {
    const proxy = await createEgressProxy({
      lookupFn: async () => [{ address: "169.254.169.254", family: 4 }],
    });
    try {
      const responseLine = await new Promise((resolve, reject) => {
        const socket = net.connect(proxy.port, "127.0.0.1", () => {
          socket.write("CONNECT metadata.example.com:443 HTTP/1.1\r\nHost: metadata.example.com:443\r\n\r\n");
        });
        socket.once("data", (chunk) => {
          resolve(chunk.toString("utf8").split("\r\n")[0]);
          socket.end();
        });
        socket.on("error", reject);
      });
      assert.match(responseLine, /^HTTP\/1\.1 403/);
    } finally {
      await proxy.close();
    }
  });
});

describe("evaluateRisk (Node.js) and Confirm token binding", () => {
  it("detects risky controls in Node.js (English, Russian, form submit)", () => {
    assert.ok(evaluateRisk({ tagName: "BUTTON", text: "Pay now", type: "button", inForm: false }));
    assert.ok(evaluateRisk({ tagName: "BUTTON", text: "Оплатить заказ", type: "button", inForm: false }));
    assert.equal(evaluateRisk({ tagName: "INPUT", text: "", type: "submit", inForm: true }), "submits a form");
    assert.equal(evaluateRisk({ tagName: "BUTTON", text: "Next", type: "", inForm: true }), "submits a form");
    assert.equal(evaluateRisk({ tagName: "BUTTON", text: "Show more", type: "button", inForm: true }), null);
    assert.equal(evaluateRisk({ tagName: "A", text: "Read documentation", type: "", inForm: false }), null);
  });

  it("asks in every language, without a name and after text was entered", () => {
    for (const text of ["Kaufen", "Jetzt löschen", "Supprimer", "S'abonner", "Comprar ahora", "Eliminar", "Видалити", "Надіслати", "Удалить", "Elimina", "Zapłać"])
      assert.ok(evaluateRisk({ tagName: "DIV", text }), text);
    assert.equal(evaluateRisk({ tagName: "BUTTON", text: "", type: "button" }), "has no name on it");
    assert.equal(evaluateRisk({ tagName: "BUTTON", text: "OK", type: "button", entered: true }), "comes after text was entered");
    assert.equal(evaluateRisk({ tagName: "A", text: "Docs", href: "https://example.com/", entered: true }), null);
    assert.equal(evaluateRisk({ tagName: "BUTTON", text: "Newsroom", type: "button" }), null);
  });

  it("knows secret fields by the page, not by what the model calls them", () => {
    assert.equal(isSecretField({ type: "password" }), true);
    assert.equal(isSecretField({ type: "text", autocomplete: "cc-number" }), true);
    assert.equal(isSecretField({ type: "text", label: "Mot de passe" }), true);
    assert.equal(isSecretField({ type: "search", name: "q" }), false);
  });

  it("binds confirm tokens to sessionKey, userId, url, origin, and element fingerprint", () => {
    const secret = "test-confirm-secret";
    const meta = { ref: "4", tagName: "BUTTON", type: "submit", text: "Buy", inForm: true };
    const fingerprint = fingerprintElement(meta);
    const url = "https://shop.example.com/checkout";
    const binding = {
      sessionKey: "chat-1",
      userId: "user-42",
      url,
      origin: originOf(url),
      fingerprint,
    };

    const now = 1_700_000_000_000;
    const token = createConfirmToken(binding, secret, 60_000, now);

    // Valid
    assert.equal(verifyConfirmToken(token, binding, secret, now + 1000), true);
    // Wrong userId
    assert.equal(verifyConfirmToken(token, { ...binding, userId: "user-99" }, secret, now + 1000), false);
    // Wrong URL
    assert.equal(verifyConfirmToken(token, { ...binding, url: "https://shop.example.com/other" }, secret, now + 1000), false);
    // Wrong origin
    assert.equal(verifyConfirmToken(token, { ...binding, origin: "https://evil.example.com" }, secret, now + 1000), false);
    // Wrong fingerprint (DOM mutated)
    assert.equal(verifyConfirmToken(token, { ...binding, fingerprint: "deadbeef" }, secret, now + 1000), false);
    // Wrong sessionKey
    assert.equal(verifyConfirmToken(token, { ...binding, sessionKey: "chat-2" }, secret, now + 1000), false);
    // Expired
    assert.equal(verifyConfirmToken(token, binding, secret, now + 61_000), false);
    // Tampered
    assert.equal(verifyConfirmToken(`${token}x`, binding, secret, now + 1000), false);
    // Missing userId rejected on creation
    assert.throws(() => createConfirmToken({ ...binding, userId: "" }, secret), { status: 400 });
  });
});
