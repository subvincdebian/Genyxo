import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import { useOwn } from "./own-settings";
import { usePreferences } from "./preferences-context";
import { noFace, spentToday, trayFace, type TrayMoney } from "./tray-face";
import { useFeedback } from "./ui";
import { isMainWindow } from "./windows";

const FRESH = 60_000;
const SETTLE = 3_000;

export function useTray({
  newTask,
  quit,
}: Readonly<{ newTask: () => void; quit: (again: boolean) => void }>) {
  const { t, lang, locale } = usePreferences();
  const { report } = useFeedback();
  const { chats, conversations, credits, newChat, openSettings, refreshCredits } =
    useWorkspace();
  const { hidden } = useOwn();
  const [money, setMoney] = useState<TrayMoney | null>(null);
  const [ready, setReady] = useState(false);
  const busy = useSyncExternalStore(chats.subscribe, chats.busy);
  const refresh = useEffectEvent(async () => {
    const usage = await refreshCredits().catch(() => null);
    if (usage) setMoney({ spent: spentToday(usage.days), at: Date.now() });
  });
  const act = useEffectEvent((id: string) => {
    if (id === "look") {
      if (!money || Date.now() - money.at > FRESH) void refresh();
      return;
    }
    if (id === "quit" || id === "restart") {
      void api.leave("heard").catch(() => {});
      return quit(id === "restart");
    }
    openSettings(id === "settings" ? "general" : null);
    if (id === "new") newChat();
    if (id === "task") newTask();
  });
  useEffect(() => {
    if (!isMainWindow) return;
    let gone = false;
    let stop = () => {};
    void api
      .onTray((id) => act(id))
      .then(
        (end) => {
          if (gone) return end();
          stop = end;
          setReady(true);
        },
        (error: unknown) => report(error),
      );
    return () => {
      gone = true;
      stop();
      void api.face(noFace).catch(() => {});
    };
  }, [report]);
  useEffect(() => {
    if (!isMainWindow || credits === null) return;
    const timer = setTimeout(() => void refresh(), SETTLE);
    return () => clearTimeout(timer);
  }, [credits]);
  const sent = useRef("");
  const face = trayFace({
    t,
    lang,
    locale,
    credits: hidden ? null : credits,
    money,
    busy,
    unread: Boolean(conversations?.some((item) => item.unread)),
  });
  useEffect(() => {
    if (!ready) return;
    const text = JSON.stringify(face);
    if (text === sent.current) return;
    sent.current = text;
    void api.face(face).catch(() => {
      sent.current = "";
    });
  }, [face, ready]);
}
