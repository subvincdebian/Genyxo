// Standalone IP-pinning Egress Proxy sidecar/gateway for Genyxo Agent Browser.
// In Kubernetes, the Chromium container has zero direct internet egress via
// NetworkPolicy; all outbound HTTP/HTTPS traffic MUST pass through this service.
import http from "node:http";
import { createEgressProxy, proxyPassword } from "./egress-proxy.mjs";

const PROXY_HOST = process.env.EGRESS_PROXY_HOST || "127.0.0.1";
const PROXY_PORT = Number(process.env.EGRESS_PROXY_PORT || 3128);
const HEALTH_PORT = Number(process.env.EGRESS_PROXY_HEALTH_PORT || 3129);

const proxy = await createEgressProxy({ host: PROXY_HOST, port: PROXY_PORT, password: proxyPassword() });

const healthServer = http.createServer((req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    const body = JSON.stringify({ ok: true, service: "browser-egress-proxy", port: proxy.port });
    res.writeHead(200, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) });
    res.end(body);
    return;
  }
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "Not found" }));
});

healthServer.listen(HEALTH_PORT, "0.0.0.0", () => {
  console.log(`egress proxy listening on ${PROXY_HOST}:${proxy.port}, health on :${HEALTH_PORT}`);
});

async function shutdown() {
  await proxy.close().catch(() => {});
  healthServer.close();
  process.exit(0);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
