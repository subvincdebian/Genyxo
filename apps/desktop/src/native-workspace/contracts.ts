export type AccountState =
  "unavailable" | "signed-out" | "awaiting-browser" | "signed-in";
export type Account = Readonly<{
  state: AccountState;
  canSignIn: boolean;
  canReadCatalog: boolean;
  canReadHistory: boolean;
  canChat: boolean;
  canStop: boolean;
  canOpenWeb: false;
  verificationCode?: string;
}>;
export type AccountAction = "status" | "begin" | "cancel" | "logout";
export const unavailable: Account = Object.freeze({
  state: "unavailable",
  canSignIn: false,
  canReadCatalog: false,
  canReadHistory: false,
  canChat: false,
  canStop: false,
  canOpenWeb: false,
});
const states: readonly AccountState[] = [
  "unavailable",
  "signed-out",
  "awaiting-browser",
  "signed-in",
];
const accountKeys = [
  "state",
  "canSignIn",
  "canReadCatalog",
  "canReadHistory",
  "canChat",
  "canStop",
  "canOpenWeb",
  "verificationCode",
];
export type Model = Readonly<{
  id: string;
  label: string;
  creditCost: number;
  reasoningLevels: readonly string[];
}>;
export type Catalog = Readonly<{
  version: 1;
  models: readonly Model[];
  capabilities: { stream: boolean; stop: boolean };
}>;
export type Summary = Readonly<{
  publicId: string;
  title: string;
  lastActivityAt: string;
}>;
export type History = Readonly<{
  version: 1;
  conversations: readonly Summary[];
  hasMore: boolean;
}>;
export const PROMPT_MAX = 4096;
const OUTPUT_MAX = 65_536;
const TOKEN_MAX = 8192;
const size = (s: string) => new TextEncoder().encode(s).byteLength;
export type Send = Readonly<{
  message: string;
  model: string;
  clientRequestId: string;
  maxCreditCost: number;
}>;
export type Terminal = "done" | "error" | "unknown" | "stopped";
export type ChatEvent = Readonly<
  { clientRequestId: string; seq: number } & (
    | { kind: "conversation"; conversationId: number }
    | { kind: "token"; text: string }
    | { kind: "terminal"; status: Terminal }
  )
>;
export type Turn = Readonly<{
  request: Send;
  state: "sending" | "streaming" | "stopping" | Terminal;
  answer: string;
  answerBytes: number;
  seq: number;
  truncated: boolean;
  conversationId?: number;
}>;
const obj = (v: unknown): Record<string, unknown> | null =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
const only = (r: Record<string, unknown>, keys: readonly string[]) =>
  Object.keys(r).every((k) => keys.includes(k));
const int = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n);
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(v);
const publicId = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
export const requestId = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(v);
const noHidden = (v: string) =>
  ![...v].some((c) => {
    const n = c.codePointAt(0)!;
    return (
      n < 32 ||
      n === 127 ||
      (n >= 0x202a && n <= 0x202e) ||
      (n >= 0x2066 && n <= 0x2069)
    );
  });
export function readAccount(raw: unknown): Account | null {
  const v = obj(raw);
  if (
    !v ||
    !only(v, accountKeys) ||
    !states.includes(v.state as AccountState) ||
    v.canOpenWeb !== false ||
    typeof v.canSignIn !== "boolean" ||
    typeof v.canReadCatalog !== "boolean" ||
    typeof v.canReadHistory !== "boolean" ||
    typeof v.canChat !== "boolean" ||
    typeof v.canStop !== "boolean"
  )
    return null;
  const state = v.state as AccountState;
  if (
    (state !== "signed-in" &&
      (v.canReadCatalog || v.canReadHistory || v.canChat || v.canStop)) ||
    ((state === "signed-in" || state === "awaiting-browser") && v.canSignIn) ||
    (v.canChat && !v.canReadCatalog) ||
    (v.canStop && !v.canChat)
  )
    return null;
  const safe: Account = {
    state,
    canOpenWeb: false,
    canSignIn: v.canSignIn,
    canReadCatalog: v.canReadCatalog,
    canReadHistory: v.canReadHistory,
    canChat: v.canChat,
    canStop: v.canStop,
  };
  if (v.verificationCode !== undefined) {
    if (
      state !== "awaiting-browser" ||
      typeof v.verificationCode !== "string" ||
      !/^\d{8}$/.test(v.verificationCode)
    )
      return null;
    return { ...safe, verificationCode: v.verificationCode };
  }
  return safe;
}
export function canBegin(a: Account) {
  return a.canSignIn && (a.state === "signed-out" || a.state === "unavailable");
}
export function readCatalog(raw: unknown): Catalog | null {
  const v = obj(raw),
    caps = obj(v?.capabilities);
  if (
    !v ||
    v.version !== 1 ||
    !only(v, ["version", "models", "capabilities"]) ||
    !caps ||
    !only(caps, ["stream", "stop"]) ||
    typeof caps.stream !== "boolean" ||
    typeof caps.stop !== "boolean" ||
    (caps.stop && !caps.stream) ||
    !Array.isArray(v.models) ||
    v.models.length > 128
  )
    return null;
  const models: Model[] = [];
  const seen = new Set<string>();
  for (const row of v.models) {
    const model = obj(row);
    if (
      !model ||
      !only(model, ["id", "label", "creditCost", "reasoningLevels"]) ||
      !id(model.id) ||
      seen.has(model.id) ||
      typeof model.label !== "string" ||
      !model.label.trim() ||
      model.label.length > 120 ||
      !noHidden(model.label) ||
      !int(model.creditCost) ||
      model.creditCost < 0 ||
      !Array.isArray(model.reasoningLevels) ||
      model.reasoningLevels.length > 10 ||
      !model.reasoningLevels.every(
        (x) => typeof x === "string" && /^[a-z0-9_-]{1,24}$/i.test(x),
      )
    )
      return null;
    seen.add(model.id);
    models.push({
      id: model.id,
      label: model.label,
      creditCost: model.creditCost,
      reasoningLevels: [...model.reasoningLevels],
    });
  }
  return {
    version: 1,
    models,
    capabilities: { stream: caps.stream, stop: caps.stop },
  };
}
const iso = (s: unknown): s is string =>
  typeof s === "string" &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(s) &&
  Number.isFinite(Date.parse(s));
export type Transcript = Readonly<{
  version: 1;
  publicId: string;
  messages: readonly Readonly<{
    role: "user" | "assistant";
    text: string;
    truncated: boolean;
  }>[];
  hasEarlier: boolean;
}>;
export function readTranscript(
  raw: unknown,
  selected: string,
): Transcript | null {
  const v = obj(raw);
  if (
    !requestId(selected) ||
    !v ||
    !only(v, ["version", "publicId", "messages", "hasEarlier"]) ||
    v.version !== 1 ||
    v.publicId !== selected ||
    typeof v.hasEarlier !== "boolean" ||
    !Array.isArray(v.messages) ||
    v.messages.length > 25
  )
    return null;
  const messages: {
    role: "user" | "assistant";
    text: string;
    truncated: boolean;
  }[] = [];
  for (const value of v.messages) {
    const m = obj(value);
    if (
      !m ||
      !only(m, ["role", "text", "truncated"]) ||
      (m.role !== "user" && m.role !== "assistant") ||
      typeof m.text !== "string" ||
      typeof m.truncated !== "boolean" ||
      m.text.length > 2048 ||
      /[\p{Cc}\p{Cf}\p{Cs}]/u.test(m.text.replace(/[\n\t]/g, ""))
    )
      return null;
    const n = [...m.text].length;
    if (n > 1024 || (m.truncated && n !== 1024)) return null;
    messages.push({ role: m.role, text: m.text, truncated: m.truncated });
  }
  return { version: 1, publicId: selected, messages, hasEarlier: v.hasEarlier };
}
export function readHistory(raw: unknown): History | null {
  const v = obj(raw);
  if (
    !v ||
    v.version !== 1 ||
    !only(v, ["version", "conversations", "hasMore"]) ||
    typeof v.hasMore !== "boolean" ||
    !Array.isArray(v.conversations) ||
    v.conversations.length > 25
  )
    return null;
  const conversations: Summary[] = [];
  const ids = new Set<string>();
  for (const row of v.conversations) {
    const c = obj(row);
    if (
      !c ||
      !only(c, ["publicId", "title", "lastActivityAt"]) ||
      !publicId(c.publicId) ||
      ids.has(c.publicId.toLowerCase()) ||
      typeof c.title !== "string" ||
      !c.title.trim() ||
      c.title.length > 240 ||
      !noHidden(c.title) ||
      !iso(c.lastActivityAt)
    )
      return null;
    ids.add(c.publicId.toLowerCase());
    conversations.push({
      publicId: c.publicId,
      title: c.title,
      lastActivityAt: c.lastActivityAt,
    });
  }
  conversations.sort(
    (a, b) =>
      Date.parse(b.lastActivityAt) - Date.parse(a.lastActivityAt) ||
      a.publicId.localeCompare(b.publicId),
  );
  return { version: 1, conversations, hasMore: v.hasMore };
}
export function canSubmit(account: Account, catalog: Catalog | null) {
  return (
    account.state === "signed-in" &&
    account.canReadCatalog &&
    account.canChat &&
    catalog?.capabilities.stream === true
  );
}
export function canStop(account: Account, catalog: Catalog | null) {
  return (
    canSubmit(account, catalog) &&
    account.canStop &&
    catalog?.capabilities.stop === true
  );
}
export function validPrompt(text: string) {
  return (
    text.trim().length > 0 && !text.includes("\0") && size(text) <= PROMPT_MAX
  );
}
export function buildRequest(
  message: string,
  model: Model,
  clientRequestId: string,
): Send | null {
  return validPrompt(message) &&
    id(model.id) &&
    requestId(clientRequestId) &&
    model.creditCost === 0
    ? {
        message: message.trim(),
        model: model.id,
        clientRequestId,
        maxCreditCost: model.creditCost,
      }
    : null;
}
export function validRequest(raw: unknown): raw is Send {
  const v = obj(raw);
  return (
    !!v &&
    only(v, ["message", "model", "clientRequestId", "maxCreditCost"]) &&
    typeof v.message === "string" &&
    validPrompt(v.message) &&
    id(v.model) &&
    requestId(v.clientRequestId) &&
    v.maxCreditCost === 0
  );
}
export function readEvent(raw: unknown): ChatEvent | null {
  const v = obj(raw);
  if (
    !v ||
    !requestId(v.clientRequestId) ||
    !int(v.seq) ||
    v.seq < 1 ||
    v.seq > 100_000
  )
    return null;
  const base = { clientRequestId: v.clientRequestId, seq: v.seq };
  if (
    v.kind === "conversation" &&
    only(v, ["clientRequestId", "seq", "kind", "conversationId"]) &&
    int(v.conversationId) &&
    v.conversationId > 0
  )
    return { ...base, kind: v.kind, conversationId: v.conversationId };
  if (
    v.kind === "token" &&
    only(v, ["clientRequestId", "seq", "kind", "text"]) &&
    typeof v.text === "string" &&
    v.text.length > 0 &&
    size(v.text) <= TOKEN_MAX
  )
    return { ...base, kind: v.kind, text: v.text };
  if (
    v.kind === "terminal" &&
    only(v, ["clientRequestId", "seq", "kind", "status"]) &&
    (v.status === "done" ||
      v.status === "error" ||
      v.status === "unknown" ||
      v.status === "stopped")
  )
    return { ...base, kind: v.kind, status: v.status };
  return null;
}
export const running = (turn: Turn) =>
  turn.state === "sending" ||
  turn.state === "streaming" ||
  turn.state === "stopping";
export function initialTurn(request: Send): Turn {
  return {
    request,
    state: "sending",
    answer: "",
    answerBytes: 0,
    seq: 0,
    truncated: false,
  };
}
export function applyEvent(turn: Turn, event: ChatEvent): Turn {
  if (
    !running(turn) ||
    event.clientRequestId !== turn.request.clientRequestId ||
    event.seq <= turn.seq
  )
    return turn;
  if (event.seq !== turn.seq + 1) return { ...turn, state: "unknown" };
  if (event.kind === "conversation") {
    if (
      turn.conversationId !== undefined &&
      turn.conversationId !== event.conversationId
    )
      return { ...turn, state: "unknown" };
    return { ...turn, conversationId: event.conversationId, seq: event.seq };
  }
  if (event.kind === "terminal")
    return { ...turn, seq: event.seq, state: event.status };
  const answerBytes = turn.answerBytes + size(event.text);
  return answerBytes > OUTPUT_MAX || turn.truncated
    ? {
        ...turn,
        seq: event.seq,
        truncated: true,
        state: turn.state === "stopping" ? "stopping" : "streaming",
      }
    : {
        ...turn,
        seq: event.seq,
        answer: turn.answer + event.text,
        answerBytes,
        state: turn.state === "stopping" ? "stopping" : "streaming",
      };
}
