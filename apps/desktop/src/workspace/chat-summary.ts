import type { Message } from "./chat-state.ts";
import { PROTOCOL_FILE, RESULTS_FILE } from "./code-agent.ts";
import type { StoredFile } from "./contracts.ts";

const routine = new Set([
  "Generating response",
  "Preparing attachments",
  "Loading conversation context",
  "Summarizing earlier messages",
  "Response saved",
  "Writing the answer",
]);

export const isHidden = (message: Message) =>
  message.role === "user" &&
  message.files.some((file) => file.name === RESULTS_FILE) &&
  (message.text === "Continue." ||
    !message.files.some((file) => file.name === PROTOCOL_FILE));

export const workSteps = (message: Message): readonly string[] =>
  message.activity.filter((step) => !routine.has(step));

export function chatSources(messages: readonly Message[]) {
  const attached = new Map<string, StoredFile>();
  const sites = new Map<string, string>();
  for (const message of messages) {
    for (const file of message.role === "user" ? message.files : [])
      if (file.name !== PROTOCOL_FILE && file.name !== RESULTS_FILE)
        attached.set(file.name, file);
    for (const url of message.sources)
      if (/^https?:\/\//.test(url) && URL.canParse(url))
        sites.set(url, new URL(url).host.replace(/^www\./, ""));
  }
  return {
    attached: [...attached.values()],
    sites: [...sites].slice(0, 30).map(([url, host]) => ({ url, host })),
  };
}
