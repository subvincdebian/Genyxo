// Shape-only renderer boundary. Rust verifies identity, transport and authorization.
export const PROMPT_BYTES = 4096;
export const TOKEN_BYTES = 8192;
export const STREAM_BYTES = 65536;
export const MAX_PACKETS = 4096;
const encoder = new TextEncoder();
export const byteLength = (value: string) => encoder.encode(value).byteLength;
export const validPrompt = (value: string) =>
  value.trim().length > 0 && byteLength(value) <= PROMPT_BYTES;
export type AuthName =
  "disabled" | "signed-out" | "awaiting-browser" | "signed-in" | "unavailable";
export type Auth = Readonly<{
  state: AuthName;
  synthetic: true;
  verificationCode?: string;
}>;
export type Request = Readonly<{ requestId: string; prompt: string }>;
export type Packet = Readonly<
  { requestId: string; seq: number } & (
    { type: "token"; token: string } | { type: "done" | "cancelled" | "error" }
  )
>;
const authStates: AuthName[] = [
  "disabled",
  "signed-out",
  "awaiting-browser",
  "signed-in",
  "unavailable",
];
const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
export function readAuth(value: unknown): Auth | null {
  const r = record(value);
  if (!r || r.synthetic !== true || !authStates.includes(r.state as AuthName))
    return null;
  const state = r.state as AuthName;
  if (r.verificationCode !== undefined) {
    if (
      state !== "awaiting-browser" ||
      typeof r.verificationCode !== "string" ||
      !/^[A-Za-z0-9-]{4,16}$/.test(r.verificationCode)
    )
      return null;
    return { state, synthetic: true, verificationCode: r.verificationCode };
  }
  return { state, synthetic: true };
}
export function validRequestId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(value);
}
export function readPacket(value: unknown): Packet | null {
  const r = record(value);
  if (
    !r ||
    !validRequestId(r.requestId) ||
    typeof r.seq !== "number" ||
    !Number.isInteger(r.seq) ||
    r.seq < 1 ||
    r.seq > MAX_PACKETS
  )
    return null;
  if (r.type === "token")
    return typeof r.token === "string" &&
      r.token.length > 0 &&
      byteLength(r.token) <= TOKEN_BYTES
      ? { type: "token", requestId: r.requestId, seq: r.seq, token: r.token }
      : null;
  if (r.type === "done" || r.type === "cancelled" || r.type === "error")
    return { type: r.type, requestId: r.requestId, seq: r.seq };
  return null;
}
export type StreamState =
  "waiting" | "streaming" | "stopping" | "done" | "cancelled" | "interrupted";
export type Turn = Readonly<{
  requestId: string;
  prompt: string;
  state: StreamState;
  lastSeq: number;
  answer: string;
  bytes: number;
}>;
export const isRunning = (s: StreamState) =>
  s === "waiting" || s === "streaming" || s === "stopping";
export function initialTurn(request: Request): Turn {
  return { ...request, state: "waiting", lastSeq: 0, answer: "", bytes: 0 };
}
export function reduceTurn(turn: Turn, packet: Packet): Turn {
  if (
    !isRunning(turn.state) ||
    packet.requestId !== turn.requestId ||
    packet.seq <= turn.lastSeq
  )
    return turn;
  if (packet.seq !== turn.lastSeq + 1) return { ...turn, state: "interrupted" };
  if (packet.type === "token") {
    const bytes = turn.bytes + byteLength(packet.token);
    if (bytes > STREAM_BYTES) return { ...turn, state: "interrupted" };
    return {
      ...turn,
      bytes,
      lastSeq: packet.seq,
      answer: turn.answer + packet.token,
      state: turn.state === "stopping" ? "stopping" : "streaming",
    };
  }
  return {
    ...turn,
    lastSeq: packet.seq,
    state:
      packet.type === "error" || (packet.type === "done" && turn.bytes === 0)
        ? "interrupted"
        : packet.type,
  };
}
export interface LabRuntime {
  status: () => Promise<Auth>;
  begin: () => Promise<Auth>;
  logout: () => Promise<Auth>;
  listen: (handler: (packet: Packet) => void) => Promise<() => void>;
  start: (request: Request) => Promise<unknown>;
  stop: (requestId: string) => Promise<boolean>;
}
