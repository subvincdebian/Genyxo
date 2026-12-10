import { NextResponse, type NextRequest } from "next/server";
import { verifyAdminSession } from "@/shared/server/admin-guard";

export async function proxy(request: NextRequest) {
  const isAdmin = await verifyAdminSession(request.headers.get("cookie"));
  if (!isAdmin) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin/:path*"],
};
