"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  deleteNotification,
  deleteNotifications,
  getNotifications,
  markNotificationRead,
  markNotificationsRead,
  parseNotification,
  type NotificationItem,
} from "./notifications-api";

type Status = "loading" | "ready" | "error" | "signed-out";

const readToken = () => {
  try {
    return localStorage.getItem("authToken");
  } catch {
    return null;
  }
};
const announceRead = () =>
  document.dispatchEvent(new Event("genyxo:notifications-read"));

export function useNotifications() {
  const [items, setItems] = useState<readonly NotificationItem[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController | null>(null);
  const readIds = useRef(new Set<number>());
  const removedIds = useRef(new Set<number>());
  const received = useRef(new Map<number, NotificationItem>());

  const settle = useCallback(
    (list: readonly NotificationItem[]) =>
      list
        .filter((item) => !removedIds.current.has(item.id))
        .map((item) =>
          readIds.current.has(item.id) ? { ...item, isRead: true } : item,
        ),
    [],
  );

  const load = useCallback(
    async (from: string) => {
      const token = readToken();
      if (!token) {
        setStatus("signed-out");
        return;
      }
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      if (from) setLoadingMore(true);
      else setStatus((now) => (now === "ready" ? now : "loading"));
      try {
        const page = await getNotifications(token, controller.signal, from);
        if (controller.signal.aborted) return;
        setItems((now) => {
          const known = new Map(page.items.map((item) => [item.id, item]));
          const before = from
            ? now
            : [...received.current.values()].reverse().filter((item) => !known.has(item.id));
          const seen = new Set(before.map((item) => item.id));
          return settle([...before, ...page.items.filter((item) => !seen.has(item.id))]);
        });
        setCursor(page.nextCursor);
        setStatus("ready");
        setFailed(false);
      } catch {
        if (controller.signal.aborted) return;
        if (from) setFailed(true);
        else setStatus("error");
      } finally {
        if (!controller.signal.aborted) setLoadingMore(false);
      }
    },
    [settle],
  );

  useEffect(() => {
    queueMicrotask(() => void load(""));
    const receive = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const detail: unknown = event.detail;
      try {
        const item = parseNotification(detail, true);
        received.current.set(item.id, item);
        setItems((now) => settle([item, ...now.filter((entry) => entry.id !== item.id)]));
        setStatus("ready");
      } catch {
        return;
      }
    };
    const resync = () => void load("");
    document.addEventListener("genyxo:notification", receive);
    document.addEventListener("genyxo:notifications-resync", resync);
    return () => {
      request.current?.abort();
      document.removeEventListener("genyxo:notification", receive);
      document.removeEventListener("genyxo:notifications-resync", resync);
    };
  }, [load, settle]);

  const send = useCallback(
    async (work: (token: string) => Promise<void>) => {
      const token = readToken();
      if (!token) {
        setStatus("signed-out");
        return false;
      }
      setFailed(false);
      try {
        await work(token);
        announceRead();
        return true;
      } catch {
        setFailed(true);
        return false;
      }
    },
    [],
  );

  const markRead = useCallback(
    async (item: NotificationItem) => {
      if (item.isRead || readIds.current.has(item.id)) return;
      readIds.current.add(item.id);
      const done = await send((token) => markNotificationRead(token, item.id));
      if (!done) readIds.current.delete(item.id);
      else setItems(settle);
    },
    [send, settle],
  );

  const show = useCallback((ids: readonly number[], isRead: boolean) => {
    const chosen = new Set(ids);
    setItems((now) => now.map((item) => (chosen.has(item.id) ? { ...item, isRead } : item)));
  }, []);

  const commitReadAll = useCallback(
    async (ids: readonly number[]) => {
      if (await send(markNotificationsRead)) ids.forEach((id) => readIds.current.add(id));
      else show(ids, false);
    },
    [send, show],
  );

  const hide = useCallback((ids: readonly number[]) => {
    ids.forEach((id) => removedIds.current.add(id));
    setItems((now) => now.filter((item) => !removedIds.current.has(item.id)));
  }, []);

  const restore = useCallback((removed: readonly NotificationItem[]) => {
    removed.forEach((item) => removedIds.current.delete(item.id));
    setItems((now) =>
      [...now, ...removed.filter((item) => !now.some((entry) => entry.id === item.id))].toSorted(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id,
      ),
    );
  }, []);

  const commitDelete = useCallback(
    async (removed: readonly NotificationItem[], all: boolean) => {
      const done = await send(async (token) => {
        if (all) await deleteNotifications(token);
        else await Promise.all(removed.map((item) => deleteNotification(token, item.id)));
      });
      if (!done) restore(removed);
    },
    [restore, send],
  );

  return {
    items,
    status,
    failed,
    hasMore: cursor !== null,
    loadingMore,
    retry: useCallback(() => void load(""), [load]),
    loadMore: useCallback(() => void load(cursor ?? ""), [cursor, load]),
    markRead,
    showRead: show,
    commitReadAll,
    hide,
    restore,
    commitDelete,
  };
}
