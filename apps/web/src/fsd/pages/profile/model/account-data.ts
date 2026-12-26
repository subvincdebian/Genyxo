import { accountRequest } from "./account";

export type SharedChat = Readonly<{
  conversationId: number;
  title: string;
  url: string;
  sharedAt: string;
  upToDate: boolean;
}>;
export type AccountFile = Readonly<{
  id: number;
  name: string;
  type: string;
  url: string | null;
  conversationId: number | null;
  conversation: string | null;
  bytes: number;
  createdAt: string;
}>;
export type RatedAnswer = Readonly<{
  conversationId: number;
  messageId: number;
  rating: "up" | "down";
  title: string;
  model: string | null;
  text: string;
  createdAt: string;
}>;
export type Device = Readonly<{
  id: string;
  name: string | null;
  userAgent: string;
  ip: string;
  createdAt: string;
  lastUsedAt: string;
  current: boolean;
}>;
export type Deletion = Readonly<{
  pending: boolean;
  dueAt: string | null;
  days: number;
}>;
export type UsageReport = Readonly<{
  totalCredits: number;
  requests: number;
  previousCredits: number;
  previousRequests: number;
  days: readonly Readonly<{
    date: string;
    credits: number;
    requests: number;
  }>[];
  models: readonly Readonly<{
    name: string;
    credits: number;
    requests: number;
  }>[];
  projects: readonly Readonly<{
    id: number | null;
    name: string | null;
    answers: number;
  }>[];
}>;
export type Items<T> = Readonly<{ items: readonly T[] }>;

export const send = <T>(path: string, method: string, body?: object) =>
  accountRequest<T>(path, {
    method,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

export async function runAll<T>(
  items: readonly T[],
  run: (item: T) => Promise<unknown>,
) {
  let failure: unknown = null;
  for (const item of items)
    try {
      await run(item);
    } catch (error) {
      failure ??= error;
    }
  if (failure) throw failure;
}

export async function openChat(id: number) {
  const { publicId } = await accountRequest<{ publicId: string }>(
    `chat/workspace/conversations/${id}/key`,
  );
  location.assign(`/c/${encodeURIComponent(publicId)}`);
}

export function forecast(
  days: readonly Readonly<{ credits: number }>[],
  balance: number,
): number | null {
  const last = days.slice(-14);
  const spent = last.reduce((sum, day) => sum + day.credits, 0);
  if (last.length < 3 || spent <= 0) return null;
  return Math.floor(balance / (spent / last.length));
}
