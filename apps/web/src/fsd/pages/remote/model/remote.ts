export type RemoteStep = Readonly<{
  id: string;
  tool: string;
  label: string;
  state: string;
  asking: boolean;
  detail: string;
}>;
export type RemoteMessage = Readonly<{
  id: string;
  role: "user" | "assistant";
  text: string;
  steps: readonly RemoteStep[];
}>;
export type RemoteView = Readonly<{
  state: "idle" | "running" | "waiting";
  folder: string | null;
  mode: string | null;
  refused: string | null;
  messages: readonly RemoteMessage[];
}>;
export type RemoteShown = Readonly<{ title: string; view: RemoteView | null }>;
export type RemoteCommand = Readonly<
  | { type: "message"; text: string }
  | { type: "approve" | "reject"; step: string }
  | { type: "stop" }
>;
type Row = Readonly<Record<string, unknown>>;

export class RemoteFailure extends Error {
  constructor(readonly reason: "sign-in" | "ended" | "busy" | "network") {
    super(reason);
  }
}

const isRow = (value: unknown): value is Row => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => typeof value === "string" ? value : "";
const rows = (value: unknown) => Array.isArray(value) ? value.filter(isRow) : [];
const optional = (value: unknown) => text(value) || null;

function readView(value: unknown): RemoteView | null {
  if (!isRow(value)) return null;
  return {
    state: value.state === "running" || value.state === "waiting" ? value.state : "idle",
    folder: optional(value.folder),
    mode: optional(value.mode),
    refused: optional(value.refused),
    messages: rows(value.messages).map((message) => ({
      id: text(message.id),
      role: message.role === "user" ? "user" : "assistant",
      text: text(message.text),
      steps: rows(message.steps).map((step) => ({
        id: text(step.id),
        tool: text(step.tool),
        label: text(step.label),
        state: text(step.state),
        asking: step.asking === true,
        detail: text(step.detail),
      })),
    })),
  };
}

const tokenKey = (id: string) => `genyxo.remote.${id}`;
const codeKey = (id: string) => `genyxo.remote-code.${id}`;

async function request(id: string, path = "", init: RequestInit = {}, phone = localStorage.getItem(tokenKey(id))): Promise<Row> {
  const headers = new Headers(init.headers);
  const session = localStorage.getItem("authToken");
  if (session) headers.set("Authorization", `Bearer ${session}`);
  if (phone) headers.set("x-genyxo-remote", phone);
  if (init.body) headers.set("Content-Type", "application/json");
  const response = await fetch(`/api/chat/remote/${encodeURIComponent(id)}${path}`, { ...init, headers, credentials: "same-origin", cache: "no-store", signal: init.signal ?? AbortSignal.timeout(15_000) }).catch(() => null);
  if (response?.ok) {
    const data: unknown = await response.json().catch(() => null);
    return isRow(data) ? data : {};
  }
  if (response?.status === 401) throw new RemoteFailure("sign-in");
  if (response && [403, 404].includes(response.status)) throw new RemoteFailure("ended");
  throw new RemoteFailure(response?.status === 409 ? "busy" : "network");
}

export function keepCode(id: string) {
  const code = location.hash.slice(1);
  if (!code) return;
  sessionStorage.setItem(codeKey(id), code);
  history.replaceState(history.state, "", location.pathname + location.search);
}

const pairing = new Map<string, Promise<void>>();

async function pair(id: string, code: string) {
  try {
    const { token } = await request(id, "/pair", { method: "POST", body: JSON.stringify({ code }) }, null);
    sessionStorage.removeItem(codeKey(id));
    localStorage.setItem(tokenKey(id), text(token));
  } catch (error) {
    if (error instanceof RemoteFailure && error.reason === "ended") sessionStorage.removeItem(codeKey(id));
    throw error;
  }
}

export async function connect(id: string) {
  const code = sessionStorage.getItem(codeKey(id));
  if (code) {
    const current = pairing.get(id) ?? pair(id, code).finally(() => pairing.delete(id));
    pairing.set(id, current);
    await current;
  }
  if (!localStorage.getItem(tokenKey(id))) throw new RemoteFailure("ended");
}

export async function readRemote(id: string, signal?: AbortSignal): Promise<RemoteShown> {
  const row = await request(id, "", { signal });
  return { title: text(row.title), view: readView(row.view) };
}

export async function sendRemote(id: string, command: RemoteCommand): Promise<string> {
  const key = crypto.randomUUID();
  await request(id, "/commands", { method: "POST", body: JSON.stringify({ id: key, ...command }) });
  return key;
}

export function forgetRemote(id: string) {
  localStorage.removeItem(tokenKey(id));
  sessionStorage.removeItem(codeKey(id));
}

export async function leaveRemote(id: string) {
  const leaving = request(id, "", { method: "DELETE" });
  forgetRemote(id);
  await leaving.catch(() => undefined);
}
