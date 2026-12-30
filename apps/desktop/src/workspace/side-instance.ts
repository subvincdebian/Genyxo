import { readKind } from "./artifact-types";
import type { ArtifactStore } from "./artifact-store";
import { HELPER, type ChatStore } from "./chat-store";
import { SideStore } from "./side-store";
import { readPlace, type SideTab } from "./side-tabs";

const key = "genyxo.desktop.side-panels.v1";
const oldKey = "genyxo.desktop.side-panel.v1";

const roomy = () => window.innerWidth > 1_100;
export const sides = new SideStore(
  {
    load: () => localStorage.getItem(key),
    save: (raw) => localStorage.setItem(key, raw),
    roomy,
  },
  readPlace(),
);
export const fileTab = (file: string): SideTab => ({
  id: `file:${file}`,
  kind: "artifact",
  file,
});

export function joinSides(chats: ChatStore, artifacts: ArtifactStore) {
  localStorage.removeItem(oldKey);
  sides.idOf = (chat) => chats.known(chat)?.conversationId ?? null;
  chats.subscribe(() => sides.settle());
  sides.handle("chat", {
    pack: ({ chat }) => {
      const found = chat ? chats.known(chat) : undefined;
      return found?.conversationId
        ? { kind: "chat", chat: found.conversationId, title: found.title }
        : null;
    },
    unpack: ({ chat, title }) =>
      chat
        ? {
            id: "chat",
            kind: "chat",
            chat: chats.open({
              id: chat,
              title: title ?? "",
              projectId: null,
            }),
          }
        : null,
  });
  sides.handle("artifact", {
    pack: ({ file }) => {
      const found = file ? artifacts.get(file) : undefined;
      return found?.id
        ? {
            kind: "artifact",
            ref: found.id,
            form: found.kind,
            title: found.title,
          }
        : null;
    },
    unpack: ({ ref, form, title }) => {
      const kind = readKind(form);
      return ref && kind ? fileTab(artifacts.open(ref, kind, title)) : null;
    },
    end: ({ id, file }) => {
      if (file && sides.home(id) === null) artifacts.close(file);
    },
  });
  sides.handle("terminal", {
    pack: ({ id, folder }) => ({
      kind: "terminal",
      form: id.split(":")[1],
      ...(folder ? { folder } : {}),
    }),
    unpack: ({ form, folder }, room) => ({
      id: `terminal:${Number(form) || 1}:${room}`,
      kind: "terminal",
      ...(folder ? { folder } : {}),
    }),
  });
  sides.handle("files", {
    pack: ({ folder, paths, path }) => ({
      kind: "files",
      ...(folder ? { folder } : {}),
      ...(paths ? { paths } : {}),
      ...(path ? { path } : {}),
    }),
    unpack: ({ folder, paths, path }) => ({
      id: "files",
      kind: "files",
      ...(folder ? { folder } : {}),
      ...(paths ? { paths } : {}),
      ...(path ? { path } : {}),
    }),
  });
  artifacts.onOpen = (file, chat) => {
    if (!chat.startsWith(HELPER)) sides.reveal(chat, fileTab(file));
  };
  window.addEventListener("pagehide", sides.write);
}
