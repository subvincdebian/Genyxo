import http from "node:http";
import https from "node:https";
import net from "node:net";
import { lookup as dnsLookup } from "node:dns/promises";
import { createHmac, timingSafeEqual } from "node:crypto";
import { resolveAndValidateHost } from "./security.mjs";

export const PROXY_USER = "genyxo";
const WEB_PORTS = new Set([80, 443]);

export const proxyPassword = (env = process.env) =>
  env.EGRESS_PROXY_PASSWORD ||
  (env.BROWSER_TOKEN ? createHmac("sha256", env.BROWSER_TOKEN).update("egress-proxy").digest("hex") : "");

function admitted(header, password) {
  if (!password) return true;
  const supplied = Buffer.from(String(header || ""));
  const expected = Buffer.from(`Basic ${Buffer.from(`${PROXY_USER}:${password}`).toString("base64")}`);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function parseConnectTarget(rawTarget) {
  const target = String(rawTarget || "").trim();
  if (!target) return null;
  let hostname;
  let portStr;
  if (target.startsWith("[")) {
    const end = target.indexOf("]");
    if (end === -1 || target[end + 1] !== ":") return null;
    hostname = target.slice(1, end);
    portStr = target.slice(end + 2);
  } else {
    const idx = target.lastIndexOf(":");
    if (idx === -1) return null;
    hostname = target.slice(0, idx);
    portStr = target.slice(idx + 1);
  }
  const port = Number(portStr);
  if (!hostname || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  return { hostname, port };
}

/**
 * Local HTTP/HTTPS egress proxy with DNS resolution and IP-pinning.
 *
 * Every outbound HTTP request and HTTPS CONNECT tunnel:
 * 1. Resolves DNS once and validates every returned IP against privateAddress().
 * 2. Connects directly to the validated pinned IP (closing DNS rebinding).
 * 3. Preserves Host header / TLS SNI for the original hostname.
 * 4. Never auto-follows 3xx redirects; Chromium re-requests redirect targets
 *    through this proxy so every hop is re-validated.
 */
export async function createEgressProxy({ lookupFn = dnsLookup, host = "127.0.0.1", port = 0, password = "", ports = WEB_PORTS } = {}) {
  if (!password && host !== "127.0.0.1" && host !== "::1") throw new Error("The egress proxy needs a password on a shared network");
  const server = http.createServer(async (req, res) => {
    if (!admitted(req.headers["proxy-authorization"], password)) {
      res.writeHead(407, { "Content-Type": "text/plain", "Proxy-Authenticate": 'Basic realm="egress"' });
      res.end("Proxy authentication required");
      return;
    }
    let url;
    try {
      url = new URL(req.url || "");
    } catch {
      res.writeHead(400, { "Content-Type": "text/plain" });
      res.end("Invalid proxy request URL");
      return;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Protocol not allowed");
      return;
    }

    if (!ports.has(Number(url.port) || (url.protocol === "https:" ? 443 : 80))) {
      res.writeHead(403, { "Content-Type": "text/plain" });
      res.end("Port not allowed");
      return;
    }

    let pinned;
    try {
      pinned = await resolveAndValidateHost(url.hostname, lookupFn);
    } catch (err) {
      res.writeHead(err?.status || 403, { "Content-Type": "text/plain" });
      res.end(err?.message || "Blocked address");
      return;
    }

    const isHttps = url.protocol === "https:";
    const targetPort = Number(url.port) || (isHttps ? 443 : 80);
    const headers = { ...req.headers, host: url.host };
    delete headers["proxy-connection"];
    delete headers["proxy-authorization"];

    const transport = isHttps ? https : http;
    const upstreamReq = transport.request(
      {
        host: pinned.ip,
        port: targetPort,
        family: pinned.family,
        method: req.method,
        path: `${url.pathname}${url.search}`,
        headers,
        servername: isHttps ? url.hostname : undefined,
      },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
        upstreamRes.pipe(res);
      },
    );

    upstreamReq.on("error", () => {
      if (!res.headersSent) {
        res.writeHead(502, { "Content-Type": "text/plain" });
      }
      res.end("Upstream connection failed");
    });

    req.pipe(upstreamReq);
  });

  server.on("connect", async (req, clientSocket, head) => {
    if (!admitted(req.headers["proxy-authorization"], password)) {
      clientSocket.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="egress"\r\n\r\n');
      return;
    }
    const parsed = parseConnectTarget(req.url);
    if (!parsed) {
      clientSocket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
      return;
    }

    if (!ports.has(parsed.port)) {
      clientSocket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }

    let pinned;
    try {
      pinned = await resolveAndValidateHost(parsed.hostname, lookupFn);
    } catch {
      clientSocket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
      return;
    }

    const upstreamSocket = net.connect({
      host: pinned.ip,
      port: parsed.port,
      family: pinned.family,
    });

    const cleanup = () => {
      clientSocket.destroy();
      upstreamSocket.destroy();
    };

    upstreamSocket.on("connect", () => {
      clientSocket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
      if (head && head.length > 0) {
        upstreamSocket.write(head);
      }
      upstreamSocket.pipe(clientSocket);
      clientSocket.pipe(upstreamSocket);
    });

    upstreamSocket.on("error", cleanup);
    clientSocket.on("error", cleanup);
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const actualPort = typeof addr === "object" && addr ? addr.port : port;
  return {
    server,
    port: actualPort,
    url: `http://${host}:${actualPort}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
