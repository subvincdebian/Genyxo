import {
  count,
  identity,
  maybe,
  rows,
  strings,
  text,
  type Row,
} from "./values.ts";

export type Session = Readonly<{
  id: string;
  device: string;
  name: string | null;
  ip: string;
  createdAt: string;
  lastUsedAt: string;
}>;
export type TransactionKind = "PURCHASE" | "SPEND" | "REFUND";
export type NoticeKind =
  "scheduled" | "support" | "billing" | "security" | "other";

const browsers = [
  ["Genyxo", /Genyxo/],
  ["Edge", /Edg\//],
  ["Opera", /OPR\//],
  ["Firefox", /Firefox\/|FxiOS/],
  ["Chrome", /Chrome\/|CriOS/],
  ["Safari", /Safari\//],
] as const;
const systems = [
  ["Windows", /Windows/],
  ["Android", /Android/],
  ["iPhone", /iPhone/],
  ["iPad", /iPad/],
  ["macOS", /Mac OS X|Macintosh/],
  ["Linux", /Linux/],
] as const;
const match = (list: readonly (readonly [string, RegExp])[], agent: string) =>
  list.find(([, sign]) => sign.test(agent))?.[0] ?? "";
export const deviceName = (agent: string) =>
  [match(browsers, agent), match(systems, agent)].filter(Boolean).join(", ");

export function readSession(row: Row): Session | null {
  const id = text(row.id);
  return id
    ? {
        id,
        device: deviceName(text(row.userAgent)),
        name: maybe(row.name),
        ip: text(row.ip),
        createdAt: text(row.createdAt),
        lastUsedAt: text(row.lastUsedAt),
      }
    : null;
}
export const readOverview = (row: Row) => ({
  credits: count(row.credits),
  hasAvatar: row.hasAvatar === true,
  hasPassword: row.hasPassword === true,
  emailVerified: row.emailVerified === true,
  providers: strings(row.providers),
});
export function readTransaction(row: Row) {
  const id = identity(row.id);
  return id
    ? {
        id,
        amount: Number(row.amount) || 0,
        credits: Number(row.creditsAmount) || 0,
        status: text(row.status),
        type: text(row.type),
        description: text(row.description),
        createdAt: text(row.createdAt),
      }
    : null;
}
export function readPurchase(row: Row) {
  const id = identity(row.id);
  return id
    ? {
        id,
        pack: text(row.pack),
        credits: count(row.credits),
        amount: count(row.amount),
        currency: text(row.currency, "USD"),
        status: text(row.status),
        method: text(row.method),
        reference: text(row.reference),
        createdAt: text(row.createdAt),
      }
    : null;
}
export function readSharedChat(row: Row) {
  const id = identity(row.conversationId);
  const url = text(row.url);
  return id && url.startsWith("https://")
    ? {
        id,
        title: text(row.title),
        url,
        sharedAt: text(row.sharedAt),
        upToDate: row.upToDate === true,
      }
    : null;
}
export type SharedChat = NonNullable<ReturnType<typeof readSharedChat>>;
export function readAccountFile(row: Row) {
  const id = identity(row.id);
  return id
    ? {
        id,
        name: text(row.name),
        type: text(row.type),
        url: maybe(row.url),
        chatId: identity(row.conversationId),
        chat: maybe(row.conversation),
        bytes: count(row.bytes),
        createdAt: text(row.createdAt),
      }
    : null;
}
export type AccountFile = NonNullable<ReturnType<typeof readAccountFile>>;
export function readRated(row: Row) {
  const chatId = identity(row.conversationId);
  const messageId = identity(row.messageId);
  const rating =
    row.rating === "up" || row.rating === "down" ? row.rating : null;
  return chatId && messageId && rating
    ? {
        chatId,
        messageId,
        rating: rating as "up" | "down",
        title: text(row.title),
        model: text(row.model),
        text: text(row.text),
        createdAt: text(row.createdAt),
      }
    : null;
}
export type Rated = NonNullable<ReturnType<typeof readRated>>;
export function readUsageReport(row: Row) {
  return {
    totalCredits: count(row.totalCredits),
    requests: count(row.requests),
    previousCredits: count(row.previousCredits),
    previousRequests: count(row.previousRequests),
    days: rows(row.days, (item) => {
      const date = maybe(item.date);
      return date ? { date, credits: count(item.credits) } : null;
    }),
    models: rows(row.models, (item) => ({
      name: text(item.name),
      credits: count(item.credits),
      requests: count(item.requests),
    })),
    projects: rows(row.projects, (item) => ({
      id: identity(item.id),
      name: maybe(item.name),
      answers: count(item.answers),
    })),
  };
}
export type UsageReport = ReturnType<typeof readUsageReport>;
export const readDeletion = (row: Row) => ({
  pending: row.pending === true,
  dueAt: maybe(row.dueAt),
  days: count(row.days) || 14,
});

export function readReferrals(row: Row) {
  const link = text(row.referralLink);
  return link.startsWith("https://")
    ? { link, balance: count(row.balance), invited: count(row.invitedCount) }
    : null;
}
export function readSource(row: Row) {
  const id = text(row.id);
  const kind = text(row.kind);
  return id && (kind === "screen" || kind === "window")
    ? {
        id,
        kind,
        title: text(row.title),
        width: count(row.width),
        height: count(row.height),
      }
    : null;
}
export type ScreenSource = NonNullable<ReturnType<typeof readSource>>;

export function noticeKind(title: string): NoticeKind {
  if (/^Scheduled task /i.test(title)) return "scheduled";
  if (/^Support /i.test(title)) return "support";
  if (/sign-in/i.test(title)) return "security";
  return /credits|payment/i.test(title) ? "billing" : "other";
}
export function readNotice(row: Row) {
  const id = identity(row.id);
  const title = text(row.title);
  return id && title
    ? {
        id,
        title,
        message: maybe(row.message) ?? "",
        createdAt: text(row.createdAt),
        kind: noticeKind(title),
        failed: /^Scheduled task couldn.t run/i.test(title),
        name: title.replace(/^Scheduled task (finished|couldn.t run):\s*/i, ""),
      }
    : null;
}
export type RemoteNotice = NonNullable<ReturnType<typeof readNotice>>;
