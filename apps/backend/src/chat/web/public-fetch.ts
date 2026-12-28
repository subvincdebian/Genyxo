import { lookup as lookupAll } from "node:dns/promises";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

/** Expand an IPv6 address into 8 16-bit hex groups for reliable prefix checks. */
function expandIPv6(raw: string): number[] | null {
  const addr = raw.split("%")[0].toLowerCase();
  // Handle embedded IPv4 (e.g. ::ffff:127.0.0.1)
  const lastColon = addr.lastIndexOf(":");
  let head = addr;
  let ipv4Groups: number[] = [];
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes(".")) {
    const v4 = addr.slice(lastColon + 1);
    if (isIP(v4) !== 4) return null;
    const octets = v4.split(".").map(Number);
    ipv4Groups = [(octets[0] << 8) | octets[1], (octets[2] << 8) | octets[3]];
    head = addr.slice(0, lastColon);
  }
  const halves = head.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];
  const targetGroups = 8 - ipv4Groups.length;
  const missing = targetGroups - left.length - right.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) return null;
  const groups = [
    ...left.map((g) => parseInt(g, 16)),
    ...Array<number>(missing).fill(0),
    ...right.map((g) => parseInt(g, 16)),
    ...ipv4Groups,
  ];
  if (
    groups.length !== 8 ||
    groups.some((g) => Number.isNaN(g) || g < 0 || g > 0xffff)
  )
    return null;
  return groups;
}

/** True for loopback, private, link-local and other addresses a server must never fetch for a user. */
export function isPrivateAddress(address: string): boolean {
  const clean = address.split("%")[0].trim();
  if (isIP(clean) === 6) {
    const g = expandIPv6(clean);
    if (!g) return true;
    const isAllZero = g.every((x) => x === 0);
    // Unspecified (::) and loopback (::1)
    if (isAllZero || (g.slice(0, 7).every((x) => x === 0) && g[7] === 1))
      return true;
    // IPv4-mapped (::ffff:0:0/96) or IPv4-compatible (::/96)
    if (
      g.slice(0, 5).every((x) => x === 0) &&
      (g[5] === 0xffff || g[5] === 0)
    ) {
      const a = (g[6] >> 8) & 0xff;
      const b = g[6] & 0xff;
      const c = (g[7] >> 8) & 0xff;
      const d = g[7] & 0xff;
      return isPrivateAddress(`${a}.${b}.${c}.${d}`);
    }
    // IPv4-translated (::ffff:0:0:0/96)
    if (
      g[0] === 0 &&
      g[1] === 0 &&
      g[2] === 0 &&
      g[3] === 0 &&
      g[4] === 0xffff &&
      g[5] === 0
    )
      return true;
    // Unique local (fc00::/7)
    if ((g[0] & 0xfe00) === 0xfc00) return true;
    // Link-local (fe80::/10) and deprecated site-local (fec0::/10)
    if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true;
    // Multicast (ff00::/8)
    if ((g[0] & 0xff00) === 0xff00) return true;
    // Discard-only (100::/64)
    if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
    // NAT64 well-known (64:ff9b::/96) & local-use (64:ff9b:1::/48)
    if (g[0] === 0x0064 && g[1] === 0xff9b && (g[2] === 0 || g[2] === 1))
      return true;
    // Documentation (2001:db8::/32), Teredo (2001::/32), Benchmarking (2001:2::/48), ORCHID (2001:10::/28, 2001:20::/28)
    if (
      g[0] === 0x2001 &&
      (g[1] === 0x0db8 ||
        g[1] === 0x0000 ||
        (g[1] === 0x0002 && g[2] === 0) ||
        (g[1] & 0xfff0) === 0x0010 ||
        (g[1] & 0xfff0) === 0x0020)
    )
      return true;
    // 6to4 (2002::/16)
    if (g[0] === 0x2002) return true;
    return false;
  }
  if (isIP(clean) !== 4) return true;
  const [a, b, c] = clean.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

class BlockedAddressError extends Error {
  readonly code = "EADDRBLOCKED";
  constructor() {
    super("This address is not allowed");
  }
}

type LookupCallback = (
  error: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/**
 * DNS lookup for the connection itself: it refuses private addresses, so the
 * address that was checked is the one the socket connects to. A separate
 * check-then-fetch would let a domain answer with a public IP for the check
 * and a private one for the request (DNS rebinding).
 */
export function publicLookup(
  hostname: string,
  options: { all?: boolean; family?: number },
  callback: LookupCallback,
) {
  dnsLookup(hostname, { family: options.family, all: true }, (error, list) => {
    if (error) return callback(error, "");
    if (!list.length || list.some((entry) => isPrivateAddress(entry.address)))
      return callback(new BlockedAddressError(), "");
    if (options.all) return callback(null, list);
    callback(null, list[0].address, list[0].family);
  });
}

export interface PublicResponse {
  status: number;
  location: string | null;
  contentType: string;
  body: string;
}

function decoded(response: IncomingMessage, maxBytes: number) {
  switch (String(response.headers["content-encoding"] || "").toLowerCase()) {
    case "gzip":
    case "x-gzip":
      return response.pipe(createGunzip({ maxOutputLength: maxBytes }));
    case "deflate":
      return response.pipe(createInflate({ maxOutputLength: maxBytes }));
    case "br":
      return response.pipe(
        createBrotliDecompress({ maxOutputLength: maxBytes }),
      );
    default:
      return response;
  }
}

/**
 * GET of a public http(s) URL without following redirects. Every connection
 * goes through publicLookup; literal IPs are checked here because Node skips
 * the lookup for them. The body is cut at maxBytes.
 */
export function publicGet(
  url: URL,
  headers: Record<string, string>,
  timeoutMs: number,
  maxBytes: number,
): Promise<PublicResponse> {
  if (url.protocol !== "http:" && url.protocol !== "https:")
    return Promise.reject(new Error("Only http and https pages can be read"));
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && isPrivateAddress(host))
    return Promise.reject(new BlockedAddressError());
  const request = url.protocol === "https:" ? httpsRequest : httpRequest;
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: "GET",
        headers: { "Accept-Encoding": "gzip, deflate, br", ...headers },
        lookup: publicLookup,
        timeout: timeoutMs,
        signal: AbortSignal.timeout(Math.max(timeoutMs, 30_000)),
      },
      (response) => {
        const status = response.statusCode || 0;
        const location = response.headers.location || null;
        const contentType = String(response.headers["content-type"] || "");
        if (status >= 300 && status < 400) {
          response.resume();
          return resolve({ status, location, contentType, body: "" });
        }
        const chunks: Buffer[] = [];
        let size = 0;
        const stream = decoded(response, maxBytes);
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          chunks.push(chunk);
          if (size >= maxBytes) {
            if (stream !== response) stream.destroy();
            response.destroy();
            req.destroy();
            finish();
          }
        });
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          resolve({
            status,
            location,
            contentType,
            body: Buffer.concat(chunks).subarray(0, maxBytes).toString("utf8"),
          });
        };
        stream.on("end", finish);
        stream.on("error", (error) => {
          if (stream !== response) stream.destroy();
          response.destroy();
          req.destroy();
          if (!done) {
            done = true;
            reject(error);
          }
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("The page took too long")));
    req.on("error", reject);
    req.end();
  });
}

const SEND_ANSWER_BYTES = 512 * 1024;

export function publicSend(
  address: string,
  init: { method: string; headers: Record<string, string>; body: string },
  timeoutMs = 15_000,
): Promise<{ ok: boolean; status: number; body: string }> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return Promise.reject(new Error("The address is not valid"));
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (url.protocol !== "https:" || url.username || url.password)
    return Promise.reject(new Error("Only plain https addresses are allowed"));
  if (isIP(host) && isPrivateAddress(host))
    return Promise.reject(new BlockedAddressError());
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      {
        method: init.method,
        headers: {
          ...init.headers,
          "Content-Length": String(Buffer.byteLength(init.body)),
        },
        lookup: publicLookup,
        signal: AbortSignal.timeout(timeoutMs),
      },
      (response) => {
        const status = response.statusCode || 0;
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > SEND_ANSWER_BYTES)
            return void req.destroy(new Error("The answer is too long"));
          chunks.push(chunk);
        });
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            ok: status >= 200 && status < 300,
            status,
            body: Buffer.concat(chunks).toString("utf8"),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end(init.body);
  });
}

export function publicBytes(
  address: string,
  maxBytes: number,
  timeoutMs = 120_000,
): Promise<{ status: number; contentType: string; bytes: Buffer }> {
  const url = new URL(address);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (url.protocol !== "https:" || (isIP(host) && isPrivateAddress(host)))
    return Promise.reject(new BlockedAddressError());
  return new Promise((resolve, reject) => {
    const req = httpsRequest(
      url,
      { lookup: publicLookup, signal: AbortSignal.timeout(timeoutMs) },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes)
            return void req.destroy(new Error("The file is too large"));
          chunks.push(chunk);
        });
        response.on("error", reject);
        response.on("end", () =>
          resolve({
            status: response.statusCode || 0,
            contentType: String(response.headers["content-type"] || ""),
            bytes: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

async function assertPublicHost(url: URL) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (url.protocol !== "https:") throw new BlockedAddressError();
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new BlockedAddressError();
    return;
  }
  const found = await lookupAll(host, { all: true }).catch(() => []);
  if (found.some(({ address }) => isPrivateAddress(address)))
    throw new BlockedAddressError();
}

export async function partnerFetch(address: string, init: RequestInit = {}) {
  let url = new URL(address);
  for (let hop = 0; hop < 4; hop++) {
    await assertPublicHost(url);
    const response = await fetch(url.toString(), {
      ...init,
      redirect: "manual",
    });
    const location = response.headers.get("location");
    if (!REDIRECTS.has(response.status) || !location) return response;
    await response.body?.cancel();
    const next = new URL(location, url);
    const reading = !init.method || init.method === "GET";
    if (next.host !== url.host || (!reading && response.status < 307))
      throw new Error("The server redirected the request elsewhere");
    url = next;
  }
  throw new Error("The server redirected too many times");
}

export async function limitedText(response: Response, maxBytes: number) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new Error("The answer is too long");
    }
    chunks.push(value);
  }
}
