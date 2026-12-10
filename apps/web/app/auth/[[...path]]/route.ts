export const runtime = "nodejs";
export const dynamic = "force-dynamic";
import { proxyBackendRequest } from "@/shared/server/backend-proxy";

const OAUTH_START_RE = /^\/auth\/([a-z0-9_-]+)$/i;
const OAUTH_CALLBACK_RE = /^\/auth\/([a-z0-9_-]+)\/callback$/i;

function oauthFailure() {
  return new Response(null, {
    status: 302,
    headers: {
      Location: "/sign-in?oauth_error=1",
    },
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const startMatch = url.pathname.match(OAUTH_START_RE);
  const callbackMatch = url.pathname.match(OAUTH_CALLBACK_RE);

  const response = await proxyBackendRequest(request);

  if (startMatch) {
    const provider = startMatch[1].toLowerCase();
    const isGoogle = provider === "google";
    const location = response.headers.get("location");
    const isRedirect =
      response.status >= 300 && response.status < 400 && Boolean(location);

    if (isGoogle || isRedirect) {
      if (!location || !isRedirect) {
        return oauthFailure();
      }
      let destination: URL;
      try {
        destination = new URL(location, request.url);
      } catch {
        return oauthFailure();
      }
      if (
        destination.protocol !== "https:" ||
        (isGoogle && destination.hostname !== "accounts.google.com")
      ) {
        return oauthFailure();
      }
      // Preserve the backend's signed gx_oauth_state Set-Cookie, PKCE
      // code_challenge, and state parameter intact.
      return response;
    }
  }

  if (
    (callbackMatch || url.pathname.endsWith("/callback")) &&
    response.status >= 400
  ) {
    return oauthFailure();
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
