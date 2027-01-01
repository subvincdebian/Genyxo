"use client";
import { useEffect, useLayoutEffect } from "react";
import { clearSessionCache, SESSION_MARKER_PREFIX } from "@/shared/lib/session-cache";

/**
 * Sessions now keep their JWT in an httpOnly cookie that scripts cannot read;
 * localStorage holds only a marker. A browser signed in before that still has
 * the JWT in storage: hand it to the API once, which moves it into the cookie
 * and returns the marker to keep instead.
 */
export function SessionCookieSync({ hasSessionCookie }: { hasSessionCookie: boolean }) {
  // A marker alone cannot authenticate. Drop it before passive effects start
  // fetching private data. Legacy bearer sessions still migrate below.
  useLayoutEffect(() => {
    if (hasSessionCookie) return;
    try {
      const marker = localStorage.getItem("authToken");
      if (marker?.startsWith(SESSION_MARKER_PREFIX)) clearSessionCache(marker);
    } catch {
      // Storage can be disabled.
    }
  }, [hasSessionCookie]);

  useEffect(() => {
    let token: string | null = null;
    try {
      token = localStorage.getItem("authToken");
    } catch {
      return;
    }
    if (!token || token.startsWith(SESSION_MARKER_PREFIX)) return;
    void fetch("/api/auth/session", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(8000),
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { access_token?: unknown } | null) => {
        const marker = data?.access_token;
        if (typeof marker !== "string" || !marker.startsWith(SESSION_MARKER_PREFIX)) return;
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
