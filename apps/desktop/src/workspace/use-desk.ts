import { useEffect, useEffectEvent, useRef } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import { codeStore } from "./code-instance";
import { announce } from "./notices";
import { useOwn } from "./own-settings";
import { usePreferences } from "./preferences-context";
import { isRunning, useTasks } from "./task-board";
import { useFeedback } from "./ui";
import { isMainWindow } from "./windows";

const DAY = 86_400_000;

function useBusy() {
  const { chats } = useWorkspace();
  const running = useTasks().some(isRunning);
  useEffect(() => {
    let last: boolean | null = null;
    const look = () => {
      const busy = running || chats.busy();
      if (busy === last) return;
      last = busy;
      void api.busy(busy).catch(() => {});
    };
    look();
    return chats.subscribe(look);
  }, [chats, running]);
}

const MESSAGE = 2_000;
function useAsked() {
  const { chats, model, navigate, prepareChat, newChat, openSettings } =
    useWorkspace();
  const { report } = useFeedback();
  const take = useEffectEvent(async () => {
    try {
      const asked = await api.quickTake();
      if (!asked) return;
      openSettings(null);
      if (asked.length > MESSAGE) {
        prepareChat({ text: asked });
        return;
      }
      const key = chats.create();
      chats.send(key, { message: asked, model });
      navigate({ page: "chat", key });
    } catch (error) {
      report(error);
    }
  });
  const tray = useEffectEvent((id: string) => {
    openSettings(id === "settings" ? "general" : null);
    if (id === "new") newChat();
  });
  useEffect(() => {
    if (!isMainWindow) return;
    const stops: (() => void)[] = [];
    let gone = false;
    const keep = (stop: () => void) => {
      if (gone) stop();
      else stops.push(stop);
    };
    void api.onTray((id) => tray(id)).then(keep, () => {});
    void api.onAsked(() => void take()).then(keep, () => {});
    void take();
    return () => {
      gone = true;
      for (const stop of stops) stop();
    };
  }, []);
}

function useOldTasks() {
  const { conversations, refreshConversations } = useWorkspace();
  const { archive } = useOwn();
  const done = useRef(new Set<number>());
  const tidy = useEffectEvent(() => {
    const border = Date.now() - archive * DAY;
    const tasks = new Set(
      codeStore.tasks().map(({ conversationId }) => conversationId),
    );
    const old = (conversations ?? []).filter((item) => {
      const at = Date.parse(item.lastActivityAt);
      return (
        tasks.has(item.id) &&
        !item.pinned &&
        !item.unread &&
        !done.current.has(item.id) &&
        at <= border
      );
    });
    if (!old.length) return;
    for (const { id } of old) done.current.add(id);
    void Promise.allSettled(
      old.map(({ id }) => api.updateConversation(id, { archived: true })),
    ).then(() => refreshConversations());
  });
  const ready = conversations !== null;
  useEffect(() => {
    if (!isMainWindow || !archive || !ready) return;
    tidy();
  }, [archive, ready]);
}

function useLowBalance() {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const { credits, openSettings } = useWorkspace();
  const { lowCredits } = useOwn();
  const before = useRef<number | null>(null);
  const warn = useEffectEvent((left: number) => {
    const text = t(
      `Credits left: ${Math.floor(left)}`,
      `Осталось кредитов: ${Math.floor(left)}`,
    );
    notify(text, {
      action: {
        label: t("Balance", "Баланс"),
        run: () => openSettings("billing"),
      },
    });
    void announce("billing", "Genyxo", text).catch(() => {});
  });
  useEffect(() => {
    if (credits === null) return;
    const last = before.current;
    before.current = credits;
    if (
      isMainWindow &&
      lowCredits &&
      credits <= lowCredits &&
      (last === null || last > lowCredits)
    )
      warn(credits);
  }, [credits, lowCredits]);
}

export function useDesk() {
  useBusy();
  useAsked();
  useOldTasks();
  useLowBalance();
  const { hidden } = useOwn();
  useEffect(() => {
    document.documentElement.toggleAttribute("data-private", hidden);
  }, [hidden]);
}
export const tellTask = (title: string, body: string) =>
  void announce("tasks", title, body).catch(() => {});
