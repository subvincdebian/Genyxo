"use client";

import { useCallback, useEffect, useState } from "react";
import { createLogger } from "@/shared/lib/logger";

const logger = createLogger("platform-session");

export interface PlatformUserState {
  id: number;
  email: string;
  username?: string;
  role?: string;
  balance: number;
  unreadNotifications: number;
}

export function usePlatformSession(pollIntervalMs = 60_000) {
  const [user, setUser] = useState<PlatformUserState | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/users/profile", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setUser(null);
        return;
      }
      const data = (await res.json()) as Partial<PlatformUserState>;
      if (typeof data.id === "number" && typeof data.email === "string") {
        setUser({
          id: data.id,
          email: data.email,
          username: data.username,
          role: data.role,
          balance: typeof data.balance === "number" ? data.balance : 0,
          unreadNotifications:
            typeof data.unreadNotifications === "number" ? data.unreadNotifications : 0,
        });
      }
    } catch (error) {
      logger.warn("Failed to refresh platform session", {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void refresh();
    });
    if (pollIntervalMs <= 0) {
      return () => {
        cancelled = true;
      };
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    }, pollIntervalMs);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [refresh, pollIntervalMs]);

  return { user, loading, refresh };
}
