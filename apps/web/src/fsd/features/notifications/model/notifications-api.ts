import { API_BASE_URL } from "@/shared/config";
import {
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
} from "@/shared/lib/notification-settings";

export interface NotificationItem {
  id: number;
  title: string;
  message: string;
  type: "SYSTEM" | "SUPPORT" | "INFO";
  isRead: boolean;
  createdAt: string;
  category: NotificationCategory | null;
  link: string | null;
  justReceived?: boolean;
}

export interface NotificationPage {
  readonly items: NotificationItem[];
  readonly nextCursor: string | null;
}

const PAGE_SIZE = 50;

function readCategory(
  value: unknown,
  type: NotificationItem["type"],
): NotificationCategory | null {
  const known = NOTIFICATION_CATEGORIES.find((item) => item.id === value);
  return known?.id ?? (type === "SUPPORT" ? "support" : null);
}

function readLink(value: unknown, category: NotificationCategory | null) {
  if (typeof value === "string" && /^\/(?![/\\])/.test(value)) return value;
  if (category === "support") return "/support";
  if (category === "billing") return "/profile#billing";
  if (category === "security") return "/profile#security";
  if (category === "scheduled") return "/scheduled";
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseNotification(
  value: unknown,
  realtime = false,
): NotificationItem {
  if (
    !isRecord(value) ||
    typeof value.id !== "number" ||
    !Number.isSafeInteger(value.id) ||
    value.id <= 0 ||
    typeof value.title !== "string" ||
    typeof value.message !== "string" ||
    (value.type !== "SYSTEM" &&
      value.type !== "SUPPORT" &&
      value.type !== "INFO") ||
    typeof value.createdAt !== "string" ||
    Number.isNaN(Date.parse(value.createdAt)) ||
    !(
      typeof value.isRead === "boolean" ||
      (realtime && value.isRead === undefined)
    )
  ) {
    throw new Error("Invalid notification response");
  }
  const category = readCategory(value.category, value.type);
  return {
    id: value.id,
    title: value.title,
    message: value.message,
    type: value.type,
    createdAt: value.createdAt,
    isRead: value.isRead === true,
    category,
    link: readLink(value.link, category),
    justReceived: realtime,
  };
}

async function request(
  path: string,
  token: string,
  signal: AbortSignal | undefined,
  method = "GET",
) {
  const response = await fetch(`${API_BASE_URL}/notifications${path}`, {
    method,
    signal,
    keepalive: method !== "GET",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  if (!response.ok) throw new Error("Notification request failed");
  return response;
}

export async function getNotifications(
  token: string,
  signal: AbortSignal,
  cursor = "",
): Promise<NotificationPage> {
  const query = new URLSearchParams({ limit: String(PAGE_SIZE) });
  if (cursor) query.set("cursor", cursor);
  const response = await request(`?${query}`, token, signal);
  const value: unknown = await response.json();
  const list = isRecord(value) ? value.items : value;
  if (!Array.isArray(list)) throw new Error("Invalid notifications response");
  const next = isRecord(value) ? value.nextCursor : null;
  return {
    items: list.map((item) => parseNotification(item)),
    nextCursor:
      typeof next === "string" || typeof next === "number" ? String(next) : null,
  };
}

export async function markNotificationRead(token: string, id: number) {
  await request(`/${id}/read`, token, undefined, "PATCH");
}

export async function markNotificationsRead(token: string) {
  await request("/read-all", token, undefined, "POST");
}

export async function deleteNotification(token: string, id: number) {
  await request(`/${id}`, token, undefined, "DELETE");
}

export async function deleteNotifications(token: string) {
  await request("", token, undefined, "DELETE");
}
