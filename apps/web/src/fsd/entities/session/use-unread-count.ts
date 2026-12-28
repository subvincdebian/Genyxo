"use client";
import { useEffect, useState } from "react";
import { API_BASE_URL } from "@/shared/config";

export function useUnreadCount(authenticated: boolean): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!authenticated) return;
    const request = new AbortController();
    const load = () => {
      const token = localStorage.getItem("authToken");
      if (!token) return;
      void fetch(`${API_BASE_URL}/notifications/unread-count`, { headers: { Authorization: `Bearer ${token}` }, signal: request.signal })
        .then(async (response) => {
          if (!response.ok) return;
          const data = (await response.json()) as { count?: number };
          if (!request.signal.aborted && Number.isFinite(data.count)) setCount(data.count ?? 0);
        })
        .catch(() => undefined);
    };
    const update = (event: Event) => {
      const next = (event as CustomEvent<{ count: number }>).detail?.count;
      if (Number.isFinite(next)) setCount(next);
    };
    load();
    document.addEventListener("genyxo:unread-count", update);
    document.addEventListener("genyxo:notifications-resync", load);
    return () => {
      request.abort();
      document.removeEventListener("genyxo:unread-count", update);
      document.removeEventListener("genyxo:notifications-resync", load);
    };
  }, [authenticated]);
  return authenticated ? count : 0;
}
