"use client";
import { useSyncExternalStore } from "react";
import { API_BASE_URL } from "@/shared/config";

// The header and sidebar share one request and one cross-tab listener.
const listeners = new Set<() => void>();
let count = 0;
let disconnect: (() => void) | undefined;
const snapshot = () => count;
const zero = () => 0;
const idle = () => () => {};

function setCount(next: number) {
  if (next === count) return;
  count = next;
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) disconnect = connect();
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      disconnect?.();
      disconnect = undefined;
      count = 0;
    }
  };
}

export function useUnreadCount(authenticated: boolean): number {
  return useSyncExternalStore(authenticated ? subscribe : idle, authenticated ? snapshot : zero, zero);
}

function connect() {
  let owner = localStorage.getItem("authToken");
  const session = () => {
    const token = localStorage.getItem("authToken");
    if (token === owner) return;
    owner = token;
    setCount(0);
    load();
  };
  document.addEventListener("genyxo:session", session);
  window.addEventListener("storage", session);
  const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("genyxo:notification-changes") : null;
  let request: AbortController | undefined;
  const load = () => {
    request?.abort();
    request = new AbortController();
    const { signal } = request;
    const token = localStorage.getItem("authToken");
    if (!token) return;
    void fetch(`${API_BASE_URL}/notifications/unread-count`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store", signal })
      .then(async (response) => {
        if (!response.ok) return;
        const data = (await response.json()) as { count?: number };
        if (!signal.aborted && Number.isFinite(data.count)) setCount(data.count ?? 0);
      })
      .catch(() => undefined);
  };
  const update = (event: Event) => {
    const next = (event as CustomEvent<{ count: number }>).detail?.count;
    if (Number.isFinite(next)) {
      request?.abort();
      setCount(next);
    }
  };
  const read = () => {
    channel?.postMessage("refresh");
    load();
  };
  if (channel) channel.onmessage = () => document.dispatchEvent(new Event("genyxo:notifications-resync"));
  load();
  document.addEventListener("genyxo:notifications-read", read);
  document.addEventListener("genyxo:notification", load);
  document.addEventListener("genyxo:unread-count", update);
  document.addEventListener("genyxo:notifications-resync", load);
  return () => {
    document.removeEventListener("genyxo:session", session);
    window.removeEventListener("storage", session);
    request?.abort();
    channel?.close();
    document.removeEventListener("genyxo:notifications-read", read);
    document.removeEventListener("genyxo:notification", load);
    document.removeEventListener("genyxo:unread-count", update);
    document.removeEventListener("genyxo:notifications-resync", load);
  };
}
