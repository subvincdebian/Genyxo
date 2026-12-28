import { NextResponse, type NextRequest } from "next/server";
import { verifyAdminSession } from "@/shared/server/admin-guard";
import { pagePolicy } from "@/shared/server/content-policy";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (
    /^\/admin(?:\/|$)/i.test(pathname) &&
    !(await verifyAdminSession(request.headers.get("cookie")))
  )
    return NextResponse.redirect(new URL("/", request.url));
  const nonce = crypto.randomUUID().replaceAll("-", "");
  const policy = pagePolicy(nonce, request.headers.get("host"));
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

export const config = {
  matcher: [
    "/admin/:path*",
    "/((?!api/|auth/|_next/|preview-frame$|site-icon/|.*\\.[a-z0-9]+$).*)",
  ],
};
