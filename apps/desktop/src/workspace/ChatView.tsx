import { useEffect, useRef, useSyncExternalStore } from "react";
import { useChat, useWorkspace } from "./app-context";
import { chatFolderOf } from "./chat-actions";
import type { CodeProject } from "./code-api";
import { codeStore } from "./code-instance";
import { setOpenedProject } from "./code-project";
import { useSignal } from "./signals";
import { Talk } from "./Talk";
import { useFolders } from "./use-folders";

const none: readonly CodeProject[] = [];

function FolderTarget({
  project,
  onOpen,
}: {
  project: CodeProject | null;
  onOpen: () => void;
}) {
  useSignal("folder", onOpen);
  useEffect(() => {
    if (project) setOpenedProject(project);
  }, [project]);
  return null;
}

export function ChatView({
  chatKey,
  side = false,
  onMissing,
}: {
  chatKey: string;
  side?: boolean;
  onMissing?: () => void;
}) {
  const chat = useChat(chatKey);
  const { chats, openConversation, newChat } = useWorkspace();
  const fresh = useRef<CodeProject | null>(null);
  const { folders, put, pick, forget, join } = useFolders();
  const session = useSyncExternalStore(codeStore.subscribe, () =>
    codeStore.get(chatKey),
  );
  useEffect(() => {
    if (chats.get(chatKey)) return;
    if (onMissing) {
      onMissing();
      return;
    }
    const id = /^c(\d+)$/.exec(chatKey);
    if (id) openConversation({ id: Number(id[1]), title: "", projectId: null });
    else newChat();
  }, [chat, chatKey, chats, newChat, onMissing, openConversation]);

  const id = chat?.conversationId ?? null;
  const known = session
    ? (session.project?.id ?? null)
    : id
      ? chatFolderOf(id)
      : null;
  const project =
    folders?.find((item) => item.id === known) ?? session?.project ?? null;
  const move = (next: CodeProject | null) => codeStore.move(chatKey, next);
  const open = () => void pick(move);
  if (!chat) return null;
  return (
    <>
      {!side && <FolderTarget project={project} onOpen={open} />}
      <Talk
        key={chatKey}
        place={side ? "side" : "chat"}
        chatKey={chatKey}
        project={project}
        projects={folders ?? none}
        settled={folders !== null || known === null}
        onChange={(next) => {
          fresh.current = next;
          put(next);
        }}
        onSelect={(next) =>
          move(
            [fresh.current, ...(folders ?? none)].find(
              (item) => item?.id === next,
            ) ?? null,
          )
        }
        onOpen={open}
        onForget={(gone) => void forget(gone, () => move(null))}
        onCreate={(items) => move(join(items))}
      />
    </>
  );
}
