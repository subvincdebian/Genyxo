const PORTAL_SECTIONS = new Set([
  "overview",
  "growth",
  "revenue",
  "prices",
  "ai",
  "users",
  "payments",
  "support",
  "audit",
  "team",
  "system",
  "board",
  "account",
  "enterprise",
  "billing",
]);

export type PortalRoute =
  | { kind: "public" }
  | { kind: "missing" }
  | { kind: "robots" }
  | { kind: "sign-in" }
  | { kind: "portal"; path: string }
  | { kind: "move"; to: string };

export function readAdminHost(value = process.env.ADMIN_HOST) {
  const host = value?.trim().toLowerCase() ?? "";
  return /^[a-z0-9.-]+(?::\d+)?$/.test(host) ? host : null;
}

const trimmed = (pathname: string) => pathname.replace(/\/+$/, "") || "/";

export function portalRoute(
  host: string | null,
  pathname: string,
  adminHost: string | null,
): PortalRoute {
  const path = trimmed(pathname);
  const inPortal = /^\/(?:admin|dashboard)(?:\/|$)/i.test(path);
  if (adminHost && host?.trim().toLowerCase() === adminHost) {
    if (path === "/robots.txt") return { kind: "robots" };
    if (path === "/") return { kind: "move", to: "/overview" };
    if (path === "/sign-in") return { kind: "sign-in" };
    return PORTAL_SECTIONS.has(path.split("/")[1])
      ? { kind: "portal", path: `/admin${path}` }
      : { kind: "missing" };
  }
  if (!inPortal) return { kind: "public" };
  if (adminHost || /^\/admin\/sign-in(?:\/|$)/i.test(path))
    return { kind: "missing" };
  if (path === "/admin" || path === "/dashboard")
    return { kind: "move", to: "/admin/overview" };
  return { kind: "portal", path };
}
