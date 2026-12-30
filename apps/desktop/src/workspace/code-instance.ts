import { api } from "./api";
import { artifacts, chats } from "./app-context";
import { browserAgent, hasBrowser } from "./browser-instance";
import { needsApproval } from "./code-agent";
import { documentShelf } from "./chat-documents";
import { codeApi } from "./code-api";
import { targetOf } from "./code-folders";
import { CodeStore, stepKey } from "./code-store";
import { addFolderNote, folderNotes } from "./folder-notes";
import { helperKey } from "./helper-chats";
import { SendQueue } from "./send-queue";
import { refreshTasks } from "./task-board";

const key = "genyxo.desktop.code-tasks.v1";

export const codeStore = new CodeStore(
  chats,
  {
    ...codeApi,
    taskStart: async (id, command, title) => {
      const task = await codeApi.taskStart(id, command, title);
      void refreshTasks();
      return task;
    },
  },
  {
    load: () => localStorage.getItem(key),
    save: (raw) => localStorage.setItem(key, raw),
  },
  undefined,
  { read: folderNotes, add: addFolderNote },
  documentShelf,
  {
    load: () => localStorage.getItem(helperKey),
    save: (raw) => localStorage.setItem(helperKey, raw),
    finished: (id) =>
      void api.updateConversation(id, { archived: true }).catch(() => {}),
  },
  hasBrowser ? browserAgent : undefined,
);

window.addEventListener("storage", (event) => {
  if (event.key === key) codeStore.sync();
});

export function asksFor(key: string) {
  const open = codeStore.pending(key);
  const session = codeStore.get(key);
  const { project } = session ?? {};
  if (!open || !session || !project) return false;
  return open.actions.some(
    (action, index) =>
      (session.steps[stepKey(open.message, index)]?.state ?? "waiting") ===
        "waiting" &&
      needsApproval(action, targetOf(project, session.extra, action).mode),
  );
}

export const waitingTasks = () =>
  codeStore
    .tasks()
    .filter(({ conversationId }) => {
      const key = chats.find(conversationId);
      return key !== undefined && codeStore.pending(key) !== null;
    })
    .map((record) => record.conversationId)
    .join();

export const sendQueue = new SendQueue({
  chat: chats.get,
  working: codeStore.working,
  stop: (chat) => chats.stop(chat),
  send: async (chat, { draft, model }) => {
    const folder = codeStore.get(chat)?.project;
    return codeStore.send(chat, {
      text: draft.text,
      files: draft.files,
      model,
      file: folder ? undefined : await artifacts.forTurn(chat),
      mode: folder ? null : draft.mode,
      skillId: draft.skill?.id,
    });
  },
});
codeStore.queued = sendQueue.holds;
chats.subscribe(sendQueue.wake);
codeStore.subscribe(sendQueue.wake);
browserAgent.subscribe(sendQueue.wake);

export function watchBusy(listener: () => void) {
  const stops = [chats, codeStore, browserAgent].map((store) =>
    store.subscribe(listener),
  );
  return () => {
    for (const stop of stops) stop();
  };
}
export const isBusy = (chat: string) =>
  codeStore.working(chat) && !asksFor(chat);
