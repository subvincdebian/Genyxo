const site = "https://genyxo.com";
const nativeNamespace = "/api/auth/native";
const desktopResume = /^\/api\/auth\/native\/browser\/[A-Za-z0-9_-]{43}\/resume$/u;

export function isDesktopSignInReturn(value: string): boolean {
  return desktopResume.exec(value)?.[0] === value;
}

export function safeAuthNext(value: string | null): string {
  if (
    !value ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\u0000-\u001f\u007f]/u.test(value)
  )
    return "/chat";
  const url = new URL(value, site);
  if (url.origin !== site || url.pathname === "/sign-in" || url.pathname === "/sign-in/")
    return "/chat";
  if (url.pathname === nativeNamespace || url.pathname.startsWith(nativeNamespace + "/"))
    return isDesktopSignInReturn(value) ? value : "/chat";
  return value;
}
