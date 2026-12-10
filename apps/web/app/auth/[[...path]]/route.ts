export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { proxyBackendRequest } from "@/shared/server/backend-proxy";

const stateCookie = "gx_oauth_state";
const STATE_HEX_RE = /^[a-f0-9]{64}$/;
const OAUTH_START_RE = /^\/auth\/([a-z0-9_-]+)$/i;
const OAUTH_CALLBACK_RE = /^\/auth\/([a-z0-9_-]+)\/callback$/i;

function isHttpsRequest(request: Request, url: URL): boolean {
  return (
    request.headers.get("x-forwarded-proto") === "https" ||
    url.protocol === "https:" ||
    process.env.NODE_ENV === "production"
  );
}

function stateCookieHeader(value: string, callbackPath: string, secure: boolean, maxAge: number): string {
  return `${stateCookie}=${value}; Path=${callbackPath}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function oauthFailure(request: Request, url: URL, callbackPath = "/auth") {
  const secure = isHttpsRequest(request, url);
  return new Response(null, {
    status: 302,
    headers: {
      Location: "/sign-in?oauth_error=1",
      "Set-Cookie": stateCookieHeader("", callbackPath, secure, 0),
    },
  });
}

function isValidStateMatch(cookie: string | undefined, returned: string | null): boolean {
  if (!cookie || !returned) return false;
  if (!STATE_HEX_RE.test(cookie) || !STATE_HEX_RE.test(returned)) return false;
  const cookieBuf = Buffer.from(cookie, "utf8");
  const returnedBuf = Buffer.from(returned, "utf8");
  if (cookieBuf.length !== returnedBuf.length) return false;
  return timingSafeEqual(cookieBuf, returnedBuf);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const secure = isHttpsRequest(request, url);
  const startMatch = url.pathname.match(OAUTH_START_RE);
  const callbackMatch = url.pathname.match(OAUTH_CALLBACK_RE);

  if (callbackMatch) {
    const provider = callbackMatch[1].toLowerCase();
    const callbackPath = `/auth/${provider}/callback`;
    const cookie = request.headers
      .get("cookie")
      ?.split(";")
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${stateCookie}=`))
      ?.slice(stateCookie.length + 1);
    const returned = url.searchParams.get("state");
    if (!isValidStateMatch(cookie, returned)) {
      return oauthFailure(request, url, callbackPath);
    }
  }

  const response = await proxyBackendRequest(request);

  if (startMatch) {
    const provider = startMatch[1].toLowerCase();
    const isGoogle = provider === "google";
    const location = response.headers.get("location");
    const isRedirect = response.status >= 300 && response.status < 400 && Boolean(location);

    if (isGoogle || isRedirect) {
      if (!location || response.status < 300 || response.status >= 400) {
        return oauthFailure(request, url, `/auth/${provider}/callback`);
      }
      const destination = new URL(location, request.url);
      if (isGoogle && destination.hostname !== "accounts.google.com") {
        return oauthFailure(request, url, `/auth/${provider}/callback`);
      }
      if (destination.protocol === "https:") {
        const state = randomBytes(32).toString("hex");
        destination.searchParams.set("state", state);
        return new Response(null, {
          status: 302,
          headers: {
            Location: destination.toString(),
            "Set-Cookie": stateCookieHeader(state, `/auth/${provider}/callback`, secure, 600),
          },
        });
      }
    }
  }

  if (callbackMatch) {
    const provider = callbackMatch[1].toLowerCase();
    const callbackPath = `/auth/${provider}/callback`;
    if (response.status >= 400) return oauthFailure(request, url, callbackPath);
    response.headers.append("Set-Cookie", stateCookieHeader("", callbackPath, secure, 0));
  } else if (url.pathname.endsWith("/callback") && response.status >= 400) {
    return oauthFailure(request, url);
  }

  return response;
}
export {
  proxyBackendRequest as HEAD,
  proxyBackendRequest as POST,
  proxyBackendRequest as PUT,
  proxyBackendRequest as PATCH,
  proxyBackendRequest as DELETE,
  proxyBackendRequest as OPTIONS,
} from "@/shared/server/backend-proxy";
