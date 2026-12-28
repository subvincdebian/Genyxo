import { request } from "node:https";
import { isIP } from "node:net";
import { Readable, Transform } from "node:stream";
import { isPrivateAddress, publicLookup } from "../web/public-fetch";
import { OwnKeyFailure } from "./own-key-failure";

const MAX_REPLY = 32 * 1024 * 1024;
const MAX_ADDRESS = 300;
const NO_BODY = new Set([204, 205, 304]);

const refused = () => new OwnKeyFailure("own_key_address");

function publicHttps(address: string): URL {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    throw refused();
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (
    url.protocol !== "https:" ||
    url.port ||
    url.username ||
    url.password ||
    (isIP(host) ? isPrivateAddress(host) : !host.includes("."))
  )
    throw refused();
  return url;
}

export function serviceAddress(value: string): string {
  const typed = value.trim();
  if (!typed || typed.length > MAX_ADDRESS) throw refused();
  const url = publicHttps(
    /^[a-z][a-z\d+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`,
  );
  if (url.search || url.hash) throw refused();
  const path = url.pathname
    .replace(/\/+$/, "")
    .replace(/\/(?:chat\/completions|models)$/, "");
  return url.origin + path;
}

export const serviceName = (address: string) => new URL(address).hostname;

export const serviceFetch: typeof fetch = async (input, init) => {
  const url = publicHttps(
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.href
        : input.url,
  );
  const body = init?.body;
  if (body && typeof body !== "string")
    throw new TypeError("Only text can be sent to this service");
  const headers = new Headers(init?.headers);
  headers.set("accept-encoding", "identity");
  if (body) headers.set("content-length", String(Buffer.byteLength(body)));
  return new Promise<Response>((resolve, reject) => {
    const call = request(
      url,
      {
        method: init?.method ?? "GET",
        headers: Object.fromEntries(headers),
        lookup: publicLookup,
        agent: false,
        signal: init?.signal ?? undefined,
      },
      (reply) => {
        const status = reply.statusCode ?? 0;
        if (status < 200 || (status >= 300 && status < 400)) {
          reply.destroy();
          reject(refused());
          return;
        }
        let size = 0;
        const limit = new Transform({
          transform(chunk: Buffer, _encoding, done) {
            size += chunk.length;
            if (size > MAX_REPLY) done(new Error("The reply is too large"));
            else done(null, chunk);
          },
        });
        reply.on("error", (error) => limit.destroy(error));
        limit.on("error", () => reply.destroy());
        limit.on("close", () => reply.destroy());
        reply.pipe(limit);
        const empty = NO_BODY.has(status);
        if (empty) limit.resume();
        resolve(
          new Response(
            empty ? null : (Readable.toWeb(limit) as ReadableStream),
            {
              status,
              headers: {
                "content-type": String(reply.headers["content-type"] ?? ""),
              },
            },
          ),
        );
      },
    );
    call.on("error", (error: NodeJS.ErrnoException) =>
      reject(
        ["EADDRBLOCKED", "ENOTFOUND"].includes(error.code ?? "")
          ? refused()
          : error,
      ),
    );
    call.end(body ?? undefined);
  });
};
