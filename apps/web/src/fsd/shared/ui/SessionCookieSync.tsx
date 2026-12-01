"use client";
import { useEffect } from "react";

const MARKER_PREFIX = "gx-cookie.";

/**
 * Sessions now keep their JWT in an httpOnly cookie that scripts cannot read;
 * localStorage holds only a marker. A browser signed in before that still has
 * the JWT in storage: hand it to the API once, which moves it into the cookie
 * and returns the marker to keep instead.
 */
export function SessionCookieSync() {
  useEffect(() => {
    let token: string | null = null;
    try {
      token = localStorage.getItem("authToken");
    } catch {
      return;
    }
    if (!token || token.startsWith(MARKER_PREFIX)) return;
    void fetch("/api/auth/session", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { access_token?: unknown } | null) => {
        const marker = data?.access_token;
        if (typeof marker !== "string" || !marker.startsWith(MARKER_PREFIX)) return;
        try {
          // Only replace the token this request moved, not a newer sign-in.
          if (localStorage.getItem("authToken") === token) localStorage.setItem("authToken", marker);
        } catch {
          /* storage is optional; the cookie already holds the session */
        }
      })
      .catch(() => {
        /* offline or expired: the next visit tries again */
      });
  }, []);
  return null;
}
