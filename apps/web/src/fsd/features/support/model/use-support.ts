"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { getConversation, getTickets } from "./support-api";

function onSession(callback: () => void) {
  document.addEventListener("genyxo:session", callback);
  window.addEventListener("storage", callback);
  return () => {
    document.removeEventListener("genyxo:session", callback);
    window.removeEventListener("storage", callback);
  };
}

function readAccount() {
  try {
    return localStorage.getItem("authToken")
      ? (localStorage.getItem("userEmail") ?? "account")
      : "";
  } catch {
    return "";
  }
}

export function useAccount(): string | null {
  return useSyncExternalStore<string | null>(
    onSession,
    readAccount,
    () => null,
  );
}

export function useTickets(
  account: string | null,
  filters: { q: string; status: string },
) {
  return useInfiniteQuery({
    queryKey: ["support", account, "list", filters],
    enabled: Boolean(account),
    initialPageParam: null as number | null,
    queryFn: ({ pageParam, signal }) => getTickets(filters, pageParam, signal),
    getNextPageParam: ({ next }) => next,
    retry: false,
  });
}

export function useConversation(account: string | null, id: number | null) {
  return useQuery({
    queryKey: ["support", account, "ticket", id],
    enabled: Boolean(account) && id !== null,
    queryFn: ({ signal }) => getConversation(id ?? 0, signal),
    retry: false,
  });
}

export function useSupportUpdates() {
  const client = useQueryClient();
  const refresh = useMemo(
    () => () => client.invalidateQueries({ queryKey: ["support"] }),
    [client],
  );
  useEffect(() => {
    function notification(event: Event) {
      if (!(event instanceof CustomEvent)) return;
      const detail: unknown = event.detail;
      if (
        detail !== null &&
        typeof detail === "object" &&
        "type" in detail &&
        detail.type === "SUPPORT"
      )
        void refresh();
    }
    const resync = () => void refresh();
    document.addEventListener("genyxo:notification", notification);
    document.addEventListener("genyxo:notifications-resync", resync);
    return () => {
      document.removeEventListener("genyxo:notification", notification);
      document.removeEventListener("genyxo:notifications-resync", resync);
    };
  }, [refresh]);
  return refresh;
}
