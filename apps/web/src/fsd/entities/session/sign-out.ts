import { clearSessionCache } from "@/shared/lib/session-cache";

export async function signOutSession() {
  const token = localStorage.getItem("authToken");
  if (token) {
    try {
      await fetch("/api/profile/logout", {
        method: "POST",
        signal: AbortSignal.timeout(5000),
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      /* Local sign-out still works when the network is unavailable. */
    }
  }
  try {
    // Clears the httpOnly session cookie even when the session already expired.
    await fetch("/api/auth/logout", { method: "POST", signal: AbortSignal.timeout(5000) });
  } catch {
    /* the cookie expires on its own */
  }
  clearSessionCache(token);
  window.location.replace(new URL("/sign-in", window.location.origin).href);
}
