import { createHmac } from "node:crypto";

const CANONICAL = "https://genyxo.com";
const LOCATOR = "[A-Za-z0-9_-]{43}";
const GET = new RegExp(
  "^/api/auth/native/(?:capabilities|session|models|profile(?:/name)?|usage/(?:7|30|90)|conversations(?:/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})?|browser/" +
    LOCATOR +
    "(?:/resume)?)$",
);
const POST = new RegExp(
  "^/api/auth/native/(?:start|wait|exchange|revoke|profile/name|workspace/[a-z]{3,16}(?:-[a-z]{3,16})?|browser/" +
    LOCATOR +
    "/decision)$",
);

export function nativeIngressProof(
  request: Request,
  nowMs = Date.now(),
): string | null {
  const url = new URL(request.url);
  if (
    url.origin !== CANONICAL ||
    request.headers.get("host") !== "genyxo.com" ||
    request.url !== CANONICAL + url.pathname ||
    !(request.method === "GET"
      ? GET.test(url.pathname)
      : request.method === "POST" && POST.test(url.pathname))
  )
    return null;
  const key = process.env.GENYXO_NATIVE_BFF_KEY;
  if (!key || !/^[A-Za-z0-9_-]{43}$/.test(key)) return null;
  const bytes = Buffer.from(key, "base64url");
  if (bytes.length !== 32 || bytes.toString("base64url") !== key) return null;
  const time = String(Math.floor(nowMs / 1000));
  const payload = [
    "genyxo-native-bff-v2",
    CANONICAL,
    request.method,
    url.pathname,
    time,
  ].join("\n");
  return (
    "v2." +
    time +
    "." +
    createHmac("sha256", bytes).update(payload).digest("base64url")
  );
}
