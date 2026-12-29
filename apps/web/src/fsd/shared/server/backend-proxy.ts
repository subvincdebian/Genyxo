import { SITE_URL } from "@/shared/config/site";
import { nativeIngressProof } from "./native-ingress-proof";
import { readAdminHost } from "./portal-route";
import { visitorProof } from "./visitor-proof";

const hopByHopHeaders = [
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
];

const untrustedProxyHeaders = [
  "x-forwarded-for",
  "x-real-ip",
  "x-forwarded-proto",
  "x-forwarded-host",
  "forwarded",
  "x-original-url",
  "x-rewrite-url",
  "x-genyxo-native-ingress",
  "x-genyxo-country",
  "x-genyxo-visitor",
];

const blockedPrefixes = [
  "/health",
  "/metrics",
  "/payment/webhook",
  "/chat/webhook/video",
];

const MAX_CONTENT_LENGTH = 50 * 1024 * 1024; // 50 MB
const UPSTREAM_TIMEOUT_MS = 30_000;
const PROFILE_NAME_PATH = "/auth/native/profile/name";
const PROFILE_NAME_BODY_LIMIT = 4096;

/* This write endpoint is the only buffered native route. Limit actual
   received bytes, not the caller's (possibly absent) Content-Length. */
async function readProfileNameBody(
  request: Request,
  signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const bytes = new Uint8Array(PROFILE_NAME_BODY_LIMIT);
  if (!request.body) return bytes.subarray(0, 0);
  const reader = request.body.getReader();
  const abort = () => {
    void reader.cancel().catch(() => {});
  };
  let length = 0;
  signal.addEventListener("abort", abort, { once: true });
  try {
    for (;;) {
      signal.throwIfAborted();
      const chunk = await reader.read();
      signal.throwIfAborted();
      if (chunk.done) return bytes.subarray(0, length);
      if (chunk.value.byteLength > PROFILE_NAME_BODY_LIMIT - length) {
        abort();
        return null;
      }
      bytes.set(chunk.value, length);
      length += chunk.value.byteLength;
    }
  } finally {
    signal.removeEventListener("abort", abort);
    reader.releaseLock();
  }
}

function limitedBody(body: ReadableStream<Uint8Array> | null) {
  let total = 0;
  return body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > MAX_CONTENT_LENGTH) controller.error(new Error("Payload too large"));
      else controller.enqueue(chunk);
    },
  }));
}

const allowedHosts = (() => {
  const hosts = new Set<string>();
  try {
    const siteHost = new URL(SITE_URL).host.toLowerCase();
    hosts.add(siteHost);
    if (!siteHost.startsWith("www.")) hosts.add(`www.${siteHost}`);
  } catch {
    // ignore invalid SITE_URL
  }
  const adminHost = readAdminHost();
  if (adminHost) hosts.add(adminHost);
  if (process.env.VERCEL_URL) {
    hosts.add(process.env.VERCEL_URL.toLowerCase());
  }
  return hosts;
})();

function isAllowedHost(host: string | null): host is string {
  if (!host) return false;
  const normalized = host.trim().toLowerCase();
  if (allowedHosts.has(normalized)) return true;
  if (process.env.NODE_ENV !== "production") {
    return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(normalized);
  }
  return false;
}

function isBlockedPath(path: string): boolean {
  let normalized = path;
  try {
    normalized = decodeURIComponent(path);
    if (/%[\da-f]{2}/i.test(normalized) && decodeURIComponent(normalized) !== normalized) return true;
  } catch {
    return true;
  }
  normalized = `/${normalized.toLowerCase().split(/[/\\]+/).filter((part) => part && part !== ".").join("/")}`;
  if (normalized.split("/").includes("..")) return true;
  return blockedPrefixes.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

function isStreamingRequest(request: Request, path: string): boolean {
  const accept = request.headers.get("accept") || "";
  if (accept.includes("text/event-stream")) return true;
  return /\/(stream|sse|events)(\/|$)/i.test(path);
}

function forwardedHeaders(original: Headers): Headers {
  const headers = new Headers(original);
  for (const name of original.get("connection")?.split(",") || []) {
    if (name.trim()) headers.delete(name.trim());
  }
  for (const name of hopByHopHeaders) headers.delete(name);
  return headers;
}

/** Same-origin HTTP bridge; BACKEND_URL is read at runtime, never in the browser. */
export async function proxyBackendRequest(request: Request): Promise<Response> {
  try {
    const contentLengthHeader = request.headers.get("content-length");
    if (contentLengthHeader) {
      const length = Number(contentLengthHeader);
      if (!Number.isFinite(length) || length < 0 || length > MAX_CONTENT_LENGTH) {
        return Response.json({ message: "Payload too large" }, { status: 413 });
      }
    }

    const incoming = new URL(request.url);
    const target = new URL(process.env.BACKEND_URL || "http://127.0.0.1:3000");
    if (!["http:", "https:"].includes(target.protocol) || target.username || target.password) {
      throw new Error("Invalid backend origin");
    }
    const path = incoming.pathname.replace(/^\/api(?=\/|$)/, "") || "/";
    const profileNameWrite =
      request.method === "POST" && path === PROFILE_NAME_PATH;
    if (isBlockedPath(path)) {
      return Response.json({ message: "Forbidden" }, { status: 403 });
    }

    // Assign pathname rather than resolving a user-controlled //host URL.
    target.pathname = target.pathname.replace(/\/$/, "") + path;
    target.search = incoming.search;
    target.hash = "";

    const headers = forwardedHeaders(request.headers);
    headers.delete("host");
    headers.delete("content-length");
    for (const name of untrustedProxyHeaders) {
      headers.delete(name);
    }

    const visitor = visitorProof(request.headers);
    if (visitor) headers.set("x-genyxo-visitor", visitor);
    const country = request.headers.get("x-vercel-ip-country");
    if (country) headers.set("x-genyxo-country", country);

    const candidateHost = request.headers.get("host") || incoming.host;
    if (isAllowedHost(candidateHost)) {
      headers.set("x-forwarded-host", candidateHost);
      const proof = nativeIngressProof(request);
      if (proof) headers.set("x-genyxo-native-ingress", proof);
    }

    // A dead upstream must not hold the request: the timeout covers waiting for
    // the response to start. Once it answers, the body (a download, a slow
    // stream) flows for as long as the browser keeps reading.
    const waiting = new AbortController();
    const timer = !profileNameWrite && isStreamingRequest(request, path)
      ? undefined
      : setTimeout(() => waiting.abort(new Error("Upstream timeout")), UPSTREAM_TIMEOUT_MS);
    const signal = AbortSignal.any([request.signal, waiting.signal]);

    let upstream: Response;
    try {
      const body = profileNameWrite
        ? await readProfileNameBody(request, signal)
        : ["GET", "HEAD"].includes(request.method)
          ? undefined
          : limitedBody(request.body);
      if (profileNameWrite && body === null)
        return Response.json({ message: "Payload too large" }, {
          status: 413,
          headers: { "Cache-Control": "private, no-store" },
        });
      const options: RequestInit & { duplex: "half" } = {
        method: request.method,
        headers,
        body,
        duplex: "half",
        signal,
        redirect: "manual",
        cache: "no-store",
      };
      upstream = await fetch(target, options);
    } finally {
      clearTimeout(timer);
    }
    const responseHeaders = forwardedHeaders(upstream.headers);
    // fetch decodes compressed upstream responses, including streamed ones.
    responseHeaders.delete("content-encoding");
    responseHeaders.delete("content-length");
    const noBody = upstream.status === 204 || upstream.status === 205 || upstream.status === 304;
    return new Response(noBody ? null : upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    // Never expose provider codes, credentials, request URLs or internal hosts.
    return Response.json({ message: "Backend unavailable" }, { status: 502 });
  }
}
