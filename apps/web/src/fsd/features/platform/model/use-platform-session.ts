"use client";

import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

export interface PlatformUserState {
  id: number;
  email: string;
  username?: string;
  role?: string;
  balance: number;
  unreadNotifications: number;
}

const PLATFORM_SESSION_KEY = ["platform", "session"] as const;

async function fetchPlatformSession(): Promise<PlatformUserState | null> {
  const res = await fetch("/api/users/profile", {
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) return null;
  const data = (await res.json()) as Partial<PlatformUserState>;
  if (typeof data.id !== "number" || typeof data.email !== "string") {
    return null;
  }
  return {
    id: data.id,
    email: data.email,
    username: data.username,
    role: data.role,
    balance: typeof data.balance === "number" ? data.balance : 0,
    unreadNotifications:
      typeof data.unreadNotifications === "number" ? data.unreadNotifications : 0,
  };
}

export function usePlatformSession(pollIntervalMs = 60_000) {
  const queryClient = useQueryClient();
  const { data: user = null, isLoading: loading } = useQuery({
    queryKey: PLATFORM_SESSION_KEY,
    queryFn: fetchPlatformSession,
    refetchInterval: pollIntervalMs > 0 ? pollIntervalMs : false,
    refetchIntervalInBackground: false,
  });

  const refresh = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: PLATFORM_SESSION_KEY });
  }, [queryClient]);

  return { user, loading, refresh };
}
