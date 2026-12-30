import { useEffect, useState } from "react";
import { useChat, useWorkspace } from "./app-context";
import { codeTaskOf } from "./chat-actions";
import { savedProject, saveProject, setOpenedProject } from "./code-project";
import { NO_FOLDER } from "./code-store";
import { Talk } from "./Talk";
import { Loading, Problem } from "./ui";
import { useSignal } from "./signals";
import { useExplain } from "./use-code-explain";
import { useFolders } from "./use-folders";

let lastTask: string | null = null;
const followers = new Set<() => void>();
export const currentCodeTask = () => lastTask;
export const onCodeTask = (listener: () => void) => {
  followers.add(listener);
  return () => {
    followers.delete(listener);
  };
};
function setLastTask(key: string) {
  lastTask = key;
  for (const listener of followers) listener();
}

export function CodeView({ initial }: { initial?: string }) {
  const { chats, navigate } = useWorkspace();
  const explain = useExplain();
  const {
    folders: data,
    error,
    reload,
    put,
    pick,
    forget,
    join,
  } = useFolders();
  const [picked, choose] = useState(savedProject);
  const [fallback] = useState(() => chats.create(null, "code-"));
  const task =
    [initial, lastTask, fallback].find((key) => key && chats.get(key)) ??
    fallback;
  const asked = useChat(initial ?? "");
  useEffect(() => {
    const live = initial && !asked ? chats.revive(initial) : null;
    if (live && live !== initial)
      navigate({ page: "code", task: live }, { replace: true });
  }, [asked, chats, initial, navigate]);
  const conversationId = useChat(task)?.conversationId ?? null;
  const owner = conversationId === null ? null : codeTaskOf(conversationId);
  const chosen = owner === NO_FOLDER ? null : (owner ?? picked);
  const missing = !chats.get(task);
  useEffect(() => {
    setLastTask(task);
    if (missing)
      navigate(
        { page: "code", task: chats.create(null, "code-") },
        { replace: true },
      );
  }, [chats, missing, navigate, task]);
  useEffect(() => {
    if (!owner || owner === NO_FOLDER) return;
    choose(owner);
    saveProject(owner);
  }, [owner]);
  const project = data?.find((item) => item.id === chosen) ?? null;

  const loaded = data !== null;
  useEffect(() => {
    if (loaded) setOpenedProject(project);
  }, [loaded, project]);
  const add = () => void pick((next) => select(next.id));
  useSignal("folder", add);

  const openTask = (key: string) => {
    setLastTask(key);
    navigate({ page: "code", task: key });
  };
  const select = (id: string | null) => {
    const chat = chats.get(task);
    if (id !== chosen && chat && (chat.conversationId || chat.messages.length))
      openTask(chats.create(null, "code-"));
    choose(id);
    if (id) saveProject(id);
  };
  if (!data)
    return (
      <div className="gx-start">
        {error === null ? (
          <Loading rows={5} shape="code" />
        ) : (
          <Problem text={explain(error)} onRetry={() => void reload()} />
        )}
      </div>
    );
  return (
    <div className="gx-code-view">
      <Talk
        key={task}
        place="code"
        project={project}
        projects={data}
        chatKey={task}
        onChange={put}
        onSelect={select}
        onOpen={add}
        onForget={(gone) => void forget(gone, () => select(null))}
        onCreate={(folders) => select(join(folders).id)}
      />
    </div>
  );
}
