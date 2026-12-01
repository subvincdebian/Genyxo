import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

/** True for loopback, private, link-local and other addresses a server must never fetch for a user. */
export function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 6) {
    const value = address.toLowerCase();
    if (value === "::1" || value === "::") return true;
    if (value.startsWith("::ffff:")) return isPrivateAddress(value.slice(7));
    // Unique local, link-local, NAT64 and documentation ranges.
    return /^(fc|fd|fe8|fe9|fea|feb|64:ff9b:|2001:db8:)/.test(value);
  }
  if (isIP(address) !== 4) return true;
  const [a, b, c] = address.split(".").map(Number);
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

function decoded(response: IncomingMessage) {
  switch (String(response.headers["content-encoding"] || "").toLowerCase()) {
    case "gzip":
    case "x-gzip":
      return response.pipe(createGunzip());
    case "deflate":
      return response.pipe(createInflate());
    case "br":
      return response.pipe(createBrotliDecompress());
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
        const stream = decoded(response);
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          chunks.push(chunk);
          if (size >= maxBytes) {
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
        stream.on("error", (error) => (done ? undefined : reject(error)));
      },
    );
    req.on("timeout", () => req.destroy(new Error("The page took too long")));
    req.on("error", reject);
    req.end();
  });
}
