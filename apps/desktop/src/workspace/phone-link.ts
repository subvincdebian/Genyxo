import { useSyncExternalStore } from "react";
import { api } from "./api";
import { chats } from "./app-context";
import { needsApproval } from "./code-agent";
import { codeApi } from "./code-api";
import { targetOf } from "./code-folders";
import { codeStore } from "./code-instance";
import { stepKey } from "./code-store";
import { Failure } from "./contracts";
import { phoneView, readPhoneCommand, type PhoneCommand } from "./phone-view";
import { isRow, text } from "./values";

export type PhoneLink = Readonly<{
  id: string;
  url: string;
  codeUntil: number;
  until: number;
  paired: boolean;
  online: boolean;
}>;
type Live = {
  link: PhoneLink;
  sent: string;
  sentAt: number;
  next: number;
  busy: boolean;
  refused: string | null;
};

const PAIRED = 1_500;
const ALONE = 4_000;
const RETRY = 5_000;
const REFRESH = 10_000;
const links = new Map<string, Live>();
const listeners = new Set<() => void>();
let worker: Worker | null = null;

const emit = () => {
  for (const listener of listeners) listener();
};
const time = (value: unknown) => (typeof value === "number" ? value : 0);

function put(key: string, live: Live, patch: Partial<PhoneLink>) {
  live.link = { ...live.link, ...patch };
  if (links.get(key) === live) emit();
}

function rest() {
  if (links.size) return;
  worker?.terminate();
  worker = null;
}

function drop(key: string) {
  if (!links.delete(key)) return;
  rest();
  emit();
}

async function obey(key: string, command: PhoneCommand): Promise<boolean> {
  if (command.type === "stop") {
    await chats.stop(key);
    return true;
  }
  if (command.type === "message") {
    const session = codeStore.get(key);
    return codeStore.send(key, {
      text: command.text,
      files: [],
      model: session?.model ?? "auto",
    });
  }
  const open = codeStore.pending(key);
  const session = codeStore.get(key);
  const index =
    open?.actions.findIndex(
      (_action, at) => stepKey(open.message, at) === command.step,
    ) ?? -1;
  if (!open || !session?.project || index < 0) return false;
  const waiting =
    (session.steps[command.step]?.state ?? "waiting") === "waiting" &&
    needsApproval(
      open.actions[index],
      targetOf(session.project, session.extra, open.actions[index]).mode,
    );
  if (!waiting) return false;
  if (command.type === "approve") codeStore.approve(key, index);
  else codeStore.reject(key, index);
  return true;
}

async function sync(key: string, live: Live) {
  const chat = chats.get(key);
  if (!chat || live.link.until <= Date.now()) return stopPhone(key);
  live.busy = true;
  const view = phoneView(
    chat,
    codeStore.get(key),
    codeStore.pending(key),
    live.refused,
  );
  const raw = JSON.stringify(view);
  const fresh = raw === live.sent && Date.now() - live.sentAt < REFRESH;
  try {
    const { paired, commands } = await api.syncPhone(
      live.link.id,
      fresh ? undefined : view,
    );
    if (!fresh) {
      live.sent = raw;
      live.sentAt = Date.now();
    }
    live.next = Date.now() + (paired ? PAIRED : ALONE);
    if (paired !== live.link.paired || !live.link.online)
      put(key, live, { paired, online: true });
    for (const item of commands) {
      const command = readPhoneCommand(item);
      if (!command || links.get(key) !== live) continue;
      if (!(await obey(key, command).catch(() => false)))
        live.refused = command.id;
      live.next = 0;
    }
  } catch (error) {
    live.sent = "";
    live.next = Date.now() + RETRY;
    if (error instanceof Failure && error.code === "missing") drop(key);
    else put(key, live, { online: false });
  }
  live.busy = false;
}

function beat() {
  for (const [key, live] of links)
    if (!live.busy && Date.now() >= live.next) void sync(key, live);
}

async function invite(id: string, title: string) {
  const value = await api.openPhone(id, title);
  const row = isRow(value) ? value : {};
  const url = text(row.url);
  if (!url.startsWith("https://")) throw new Failure("server");
  return { url, codeUntil: time(row.codeUntil), until: time(row.until) };
}

export async function startPhone(key: string, title: string) {
  const project = codeStore.get(key)?.project;
  if (project?.trusted) await codeApi.permit(project.id).catch(() => {});
  const known = links.get(key);
  const id = known?.link.id ?? crypto.randomUUID();
  const opened = await invite(id, title);
  if (known && links.get(key) === known) return put(key, known, opened);
  links.set(key, {
    link: { id, ...opened, paired: false, online: true },
    sent: "",
    sentAt: 0,
    next: 0,
    busy: false,
    refused: null,
  });
  if (!worker) {
    worker = new Worker(new URL("./pulse.worker.ts", import.meta.url), {
      type: "module",
    });
    worker.onmessage = beat;
  }
  emit();
}

export async function stopPhone(key: string) {
  const live = links.get(key);
  if (!live) return;
  drop(key);
  await api.closePhone(live.link.id).catch(() => {});
}

export async function stopPhones() {
  await Promise.all([...links.keys()].map(stopPhone));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
let phones: readonly Readonly<{
  key: string;
  title: string;
  link: PhoneLink;
}>[] = [];
function phoneList() {
  const next = [...links].map(([key, { link }]) => ({
    key,
    title: chats.get(key)?.title ?? "",
    link,
  }));
  if (
    next.length !== phones.length ||
    next.some(
      ({ key, link, title }, index) =>
        phones[index].key !== key ||
        phones[index].link !== link ||
        phones[index].title !== title,
    )
  )
    phones = next;
  return phones;
}
export const usePhones = () => useSyncExternalStore(subscribe, phoneList);
export const usePhone = (key: string | null): PhoneLink | null =>
  useSyncExternalStore(subscribe, () =>
    key ? (links.get(key)?.link ?? null) : null,
  );
