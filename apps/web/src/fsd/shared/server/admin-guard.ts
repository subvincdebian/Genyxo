const SESSION_COOKIE_NAME = "gx_session";

function hasSessionCookie(cookieHeader: string | null): boolean {
  if (!cookieHeader) return false;
  return cookieHeader
    .split(";")
    .some((part) => {
      const idx = part.indexOf("=");
      if (idx <= 0) return false;
      const name = part.slice(0, idx).trim();
      const value = part.slice(idx + 1).trim();
      return name === SESSION_COOKIE_NAME && value.length > 0;
    });
}

function resolveBackendOrigin(): URL | null {
  try {
    const target = new URL(process.env.BACKEND_URL || "http://127.0.0.1:3000");
    if (
      !["http:", "https:"].includes(target.protocol) ||
      target.username ||
      target.password
    ) {
      return null;
    }
    return target;
  } catch {
    return null;
  }
}

/**
 * Verifies on the server that the incoming session cookie belongs to an
 * authenticated administrator by querying the backend admin guard endpoint.
 */
export async function verifyAdminSession(
  cookieHeader: string | null,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!hasSessionCookie(cookieHeader)) return false;
  const origin = resolveBackendOrigin();
  if (!origin) return false;

  const target = new URL(origin.href);
  target.pathname =
    target.pathname.replace(/\/$/, "") +
    "/are-you-sure-you-want-to-admin/users";
  target.search = "?page=1&limit=1";

  try {
    const response = await fetchImpl(target, {
      method: "GET",
      headers: {
        cookie: cookieHeader as string,
      },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
