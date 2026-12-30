import { planAsList } from "./plan-steps.ts";
import type { Chat, Message } from "./chat-state.ts";
import { isHidden } from "./chat-summary.ts";
import {
  label,
  needsApproval,
  parseReply,
  visibleProse,
  type Action,
} from "./code-agent.ts";
import { targetOf } from "./code-folders.ts";
import { stepKey, type Session } from "./code-store.ts";
import { isRow, text } from "./values.ts";

const MAX_MESSAGES = 24;
const MAX_TEXT = 8_000;
const MAX_DETAIL = 2_400;
const MAX_BYTES = 48_000;

export type PhoneStep = Readonly<{
  id: string;
  tool: Action["tool"];
  label: string;
  state: "waiting" | "running" | "done" | "failed" | "rejected" | "past";
  asking: boolean;
  detail: string;
}>;
export type PhoneMessage = Readonly<{
  id: string;
  role: "user" | "assistant";
  text: string;
  steps: readonly PhoneStep[];
}>;
export type PhoneView = Readonly<{
  state: "idle" | "running" | "waiting";
  folder: string | null;
  mode: string | null;
  refused: string | null;
  messages: readonly PhoneMessage[];
}>;
export type PhoneCommand = Readonly<{
  id: string;
  type: "message" | "approve" | "reject" | "stop";
  text: string;
  step: string;
}>;

const cut = (value: string, limit: number) =>
  value.length > limit ? `${value.slice(0, limit)}…` : value;
const detail = (action: Action): string => {
  switch (action.tool) {
    case "run":
      return action.command;
    case "edit":
      return `− ${action.search}\n+ ${action.replace}`;
    case "write":
      return action.content;
    default:
      return "";
  }
};
const clean = (value: string) =>
  planAsList(visibleProse(value))
    .replace(
      / {0,3}`{3,}genyxo-[a-z-]+[^\n]*(?:\n[\s\S]*?(?:\n {0,3}`{3,}|$)|$)/g,
      "",
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export function phoneView(
  chat: Chat,
  session: Session | undefined,
  open: Readonly<{ message: Message; actions: readonly Action[] }> | null,
  refused: string | null = null,
): PhoneView {
  const project = session?.project ?? null;
  const messages = chat.messages
    .filter((message) => !isHidden(message))
    .slice(-MAX_MESSAGES)
    .map((message): PhoneMessage => {
      const actions =
        message.role === "assistant" && project
          ? parseReply(message.text).actions
          : [];
      return {
        id: message.key,
        role: message.role,
        text: cut(
          message.role === "user" ? message.text : clean(message.text),
          MAX_TEXT,
        ),
        steps: actions.map((action, index) => {
          const id = stepKey(message, index);
          const current = open?.message.key === message.key;
          const state =
            session?.steps[id]?.state ?? (current ? "waiting" : "past");
          const asking =
            current &&
            project !== null &&
            state === "waiting" &&
            needsApproval(
              action,
              targetOf(project, session?.extra ?? [], action).mode,
            );
          return {
            id,
            tool: action.tool,
            label: cut(label(action), 300),
            state,
            asking,
            detail: asking ? cut(detail(action), MAX_DETAIL) : "",
          };
        }),
      };
    })
    .filter((message) => message.text || message.steps.length);
  const view: PhoneView = {
    state: messages.some((message) => message.steps.some((step) => step.asking))
      ? "waiting"
      : chat.active ||
          Object.values(session?.steps ?? {}).some(
            (step) => step.state === "running",
          )
        ? "running"
        : "idle",
    folder: project?.name ?? null,
    mode: project?.mode ?? null,
    refused,
    messages,
  };
  const encoder = new TextEncoder();
  let shown = view;
  while (
    shown.messages.length > 1 &&
    encoder.encode(JSON.stringify(shown)).length > MAX_BYTES
  )
    shown = { ...shown, messages: shown.messages.slice(1) };
  return shown;
}

export function readPhoneCommand(value: unknown): PhoneCommand | null {
  if (!isRow(value)) return null;
  const type = (["message", "approve", "reject", "stop"] as const).find(
    (item) => item === value.type,
  );
  const id = text(value.id);
  return type && id
    ? { id, type, text: text(value.text), step: text(value.step) }
    : null;
}
