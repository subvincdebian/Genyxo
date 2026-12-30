type Wait = Readonly<{
  resolve: (value: unknown) => void;
  reject: (error: unknown) => void;
}>;
type Row = Record<string, unknown>;

const AGAIN = 300;
const id = crypto.randomUUID().slice(0, 8);
const waits = new Map<string, Wait>();
const listeners = new Map<string, Set<(payload: unknown) => void>>();
let serial = 0;
let port: chrome.runtime.Port | null = null;
let place = 0;

function take(message: unknown) {
  const row = message as Row;
  if (typeof row.id === "string") {
    const wait = waits.get(row.id);
    waits.delete(row.id);
    if (row.ok === true) wait?.resolve(row.value);
    else wait?.reject(row.value);
    return;
  }
  for (const listener of listeners.get(String(row.name)) ?? [])
    listener(row.payload);
}

function join() {
  const next = chrome.runtime.connect({ name: `panel:${id}:${place}` });
  port = next;
  next.onMessage.addListener(take);
  next.onDisconnect.addListener(() => {
    port = null;
    const lost = [...waits.values()];
    waits.clear();
    for (const wait of lost) wait.reject({ code: "interrupted" });
    setTimeout(join, AGAIN);
  });
}

const started = chrome.windows.getCurrent().then((window) => {
  place = window.id ?? 0;
  join();
});

export const windowPlace = () => place;

export async function ask(name: string, input: unknown = {}): Promise<unknown> {
  await started;
  return new Promise((resolve, reject) => {
    if (!port) {
      reject({ code: "offline" });
      return;
    }
    serial += 1;
    const request = `${id}:${serial}`;
    waits.set(request, { resolve, reject });
    port.postMessage({ id: request, name, input });
  });
}

export function hear(name: string, listener: (payload: unknown) => void) {
  const found = listeners.get(name) ?? new Set();
  listeners.set(name, found.add(listener));
  return () => {
    found.delete(listener);
  };
}
