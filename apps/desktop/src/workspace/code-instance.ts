import { chats } from "./app-context";
import { codeApi } from "./code-api";
import { CodeStore } from "./code-store";

const key = "genyxo.desktop.code-tasks.v1";

export const codeStore = new CodeStore(chats, codeApi, {
  load: () => localStorage.getItem(key),
  save: (raw) => localStorage.setItem(key, raw),
});

window.addEventListener("storage", (event) => {
  if (event.key === key) codeStore.sync();
});

export const waitingTasks = () =>
  codeStore
    .tasks()
    .filter(({ conversationId }) => {
      const key = chats.find(conversationId);
      return key !== undefined && codeStore.pending(key) !== null;
    })
    .map((record) => record.conversationId)
    .join();
