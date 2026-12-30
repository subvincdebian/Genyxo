import { NextResponse, type NextRequest } from "next/server";
import { verifyAdminSession } from "@/shared/server/admin-guard";
import { pagePolicy } from "@/shared/server/content-policy";
import { portalRoute, readAdminHost } from "@/shared/server/portal-route";

const PRIVATE_HEADERS = {
  "X-Robots-Tag": "noindex, nofollow",
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
};

const OWN_HEADERS =
  /^\/(?:robots\.txt|sitemap\.xml|manifest\.webmanifest|preview-frame|site-icon(?:\/.*)?)$/;

function kept(response: NextResponse, isPrivate: boolean) {
  if (isPrivate)
    for (const [name, value] of Object.entries(PRIVATE_HEADERS))
      response.headers.set(name, value);
  return response;
}

export async function proxy(request: NextRequest) {
  const adminHost = readAdminHost();
  const host = request.headers.get("host");
  const onAdminHost =
    adminHost !== null && host?.trim().toLowerCase() === adminHost;
  const route = portalRoute(host, request.nextUrl.pathname, adminHost);
  if (route.kind === "robots")
    return kept(
      new NextResponse("User-agent: *\nDisallow: /\n", {
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      }),
      true,
    );

  if (route.kind === "public" && OWN_HEADERS.test(request.nextUrl.pathname))
    return NextResponse.next();

  const guarded =
    route.kind === "portal" ||
    route.kind === "sign-in" ||
    route.kind === "move";
  const staff =
    guarded &&
    (await verifyAdminSession(
      request.headers.get("cookie"),
      fetch,
      request.nextUrl.origin,
    ));
  const move = (path: string) =>
    kept(NextResponse.redirect(new URL(path, request.url)), true);
  if (onAdminHost && guarded) {
    if (!staff && route.kind !== "sign-in") return move("/sign-in");
    if (staff && route.kind === "sign-in") return move("/overview");
  }
  if (staff && route.kind === "move") return move(route.to);

  const nonce = crypto.randomUUID().replaceAll("-", "");
  const policy = pagePolicy(nonce, host);
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("x-pathname", request.nextUrl.pathname);
  headers.set("Content-Security-Policy", policy);
  headers.delete("x-genyxo-portal");
  const target = (path: string) => {
    if (path === request.nextUrl.pathname)
      return NextResponse.next({ request: { headers } });
    const url = request.nextUrl.clone();
    url.pathname = path;
    return NextResponse.rewrite(url, { request: { headers } });
  };

  let response: NextResponse;
  if (route.kind === "public") response = NextResponse.next({ request: { headers } });
  else if (route.kind === "sign-in") {
    headers.set("x-genyxo-portal", "host");
    response = target("/admin/sign-in");
  } else if (route.kind === "portal" && staff) {
    headers.set("x-genyxo-portal", onAdminHost ? "host" : "path");
    response = target(route.path);
  } else response = target("/page-not-found");
  response.headers.set("Content-Security-Policy", policy);
  return kept(response, onAdminHost || (route.kind === "portal" && staff));
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/robots.txt",
    "/sitemap.xml",
    "/manifest.webmanifest",
    "/preview-frame",
    "/site-icon/:path*",
    "/((?!api/|auth/|_next/|preview-frame$|site-icon/|.*\\.[a-z0-9]+$).*)",
  ],
};
