import "../fonts.css";
import "../workspace.css";
import "../prose.css";
import "../chat.css";
import "./pet.css";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type RefObject,
} from "react";
import { PETS, updatePetSettings } from "@/shared/lib/pets";
import {
  createPetEngine,
  type PetEngine,
} from "@/widgets/pet/model/pet-engine";
import { api } from "../api";
import { ChatStore } from "../chat-store";
import { CrashGuard } from "../Crash";
import { leaveHandoff, type Handoff } from "../handoff";
import { petArt } from "../pet-art";
import { petChannel, type PetNews } from "../pet-news";
import { usePetSettings } from "../pet-settings";
import { PreferencesProvider, usePreferences } from "../preferences-context";
import { TooltipLayer } from "../Tooltip";
import { calm } from "../theme";
import {
  Button,
  FeedbackProvider,
  IconButton,
  MenuItems,
  useFeedback,
} from "../ui";
import { PetChat } from "./PetChat";
import {
  dueReminder,
  fromNotice,
  keepReminders,
  loadReminders,
  snoozed,
  withReminder,
  type Reminder,
} from "./reminders";

const store = new ChatStore(api);
const SNOOZE = 10 * 60_000;
const LOOK = 50;
const PANEL = { width: 368, height: 480 };
const GAP = 10;

type Side = Readonly<{ above: boolean; left: boolean; room: number }>;

function useZones(root: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    let held = false;
    let last = "";
    const look = () => {
      const list = [
        ...document.querySelectorAll<HTMLElement>(
          "[data-zone], .gx-notice, .gx-popover:popover-open, dialog[open]",
        ),
      ]
        .slice(0, 24)
        .map((element) => {
          const box = element.getBoundingClientRect();
          const inset = element.dataset.zone === "pet" ? box.width * 0.08 : 0;
          return [
            Math.round(box.left + inset),
            Math.round(box.top + inset),
            Math.round(box.width - inset * 2),
            Math.round(box.height - inset * 2),
          ] as const;
        })
        .filter(([, , width, height]) => width > 0 && height > 0);
      const holding = held || root.current?.dataset.holding !== undefined;
      const now = JSON.stringify([list, holding]);
      if (now === last) return;
      last = now;
      api.petZones(list, holding).catch(() => {
        last = "";
      });
    };
    const press = () => {
      held = true;
      look();
    };
    const release = () => {
      held = false;
      look();
    };
    const timer = setInterval(look, LOOK);
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    window.addEventListener("blur", release);
    look();
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
      window.removeEventListener("blur", release);
    };
  }, [root]);
}

function useReminders(engine: RefObject<PetEngine | null>) {
  const [list, setList] = useState(loadReminders);
  const [now, setNow] = useState(() => Date.now());
  const save = useCallback(
    (change: (list: readonly Reminder[]) => readonly Reminder[]) =>
      setList((current) => {
        const next = change(current);
        keepReminders(next);
        return next;
      }),
    [],
  );
  useEffect(() => {
    if (!list.length) return;
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [list.length]);
  const due = dueReminder(list, now);
  const shown = due?.key;
  const failed = due?.failed;
  useEffect(() => {
    if (shown) engine.current?.play(failed ? "failed" : "jump");
  }, [engine, failed, shown]);
  const add = useCallback(
    (item: Reminder) => {
      setNow(Date.now());
      save((current) => withReminder(current, item));
    },
    [save],
  );
  return {
    due,
    add,
    snooze: (key: string) =>
      save((current) => snoozed(current, key, Date.now() + SNOOZE)),
    dismiss: (key: string) =>
      save((current) => current.filter((item) => item.key !== key)),
  };
}

function Companion() {
  const { t, explain } = usePreferences();
  const { report } = useFeedback();
  const pet = usePetSettings();
  const info = PETS.find((item) => item.id === pet.id) ?? PETS[0];
  const root = useRef<HTMLDivElement>(null);
  const sprite = useRef<HTMLDivElement>(null);
  const engine = useRef<PetEngine | null>(null);
  const [panel, setPanel] = useState<"chat" | "menu" | null>(null);
  const [side, setSide] = useState<Side>({
    above: true,
    left: true,
    room: PANEL.height,
  });
  const [chatKey, setChatKey] = useState(() => store.create());
  const [shooting, setShooting] = useState(false);
  const chat = useSyncExternalStore(store.subscribe, () => store.get(chatKey));
  const reminders = useReminders(engine);
  const spot = useRef(`${pet.x}:${pet.y}`);
  const [seat, setSeat] = useState(0);
  const outside = `${pet.x}:${pet.y}`;
  useZones(root);

  const settle = useCallback(() => {
    const box = engine.current?.position();
    if (!box) return;
    const above = box.y - GAP;
    const below = innerHeight - box.y - box.height - GAP;
    const up = above >= PANEL.height || above >= below;
    setSide({
      above: up,
      left: box.x + PANEL.width > innerWidth - 8,
      room: Math.max(220, Math.min(PANEL.height, (up ? above : below) - 8)),
    });
  }, []);
  const toggle = useRef(() => {});
  useEffect(() => {
    toggle.current = () => {
      settle();
      setPanel((now) => (now ? null : "chat"));
    };
  });

  useEffect(() => {
    if (outside === spot.current) return;
    spot.current = outside;
    setSeat((value) => value + 1);
  }, [outside]);
  const start = useRef(pet);
  useLayoutEffect(() => {
    start.current = pet;
  });
  useLayoutEffect(() => {
    if (!root.current || !sprite.current) return;
    const created = createPetEngine({
      root: root.current,
      sprite: sprite.current,
      size: start.current.size,
      start: start.current,
      reducedMotion: calm,
      onMoved: (x, y) => {
        spot.current = `${x}:${y}`;
        updatePetSettings({ x, y });
        settle();
      },
      onClick: () => toggle.current(),
    });
    engine.current = created;
    if (!seat) created.play("wave");
    window.addEventListener("resize", settle);
    return () => {
      window.removeEventListener("resize", settle);
      engine.current = null;
      created.destroy();
    };
  }, [seat, settle]);
  useEffect(() => {
    engine.current?.setSize(pet.size);
    settle();
  }, [pet.size, settle]);

  const last = chat?.messages.at(-1);
  const talking = last?.status === "streaming" ? last.text.length : 0;
  useEffect(() => {
    if (talking) engine.current?.talk();
  }, [talking]);
  const [work, setWork] = useState<ReadonlySet<string>>(new Set());
  const busy = Boolean(chat?.active) || work.size > 0;
  const open = panel === "chat";
  useEffect(() => {
    engine.current?.setBase(busy ? "think" : open ? "listen" : "idle");
  }, [busy, open, seat]);

  const { add } = reminders;
  const words = useRef({ ready: "", failed: "" });
  useEffect(() => {
    words.current = {
      ready: t("The answer is ready", "Ответ готов"),
      failed: t("The answer did not work out", "Не удалось получить ответ"),
    };
  });
  useEffect(() => {
    const channel = petChannel();
    channel.onmessage = ({ data }: MessageEvent<PetNews>) => {
      if (data.kind === "busy")
        setWork((now) => {
          const next = new Set(now);
          if (data.busy) next.add(data.from);
          else next.delete(data.from);
          return next;
        });
      if (data.kind === "notice") add(fromNotice(data.notice, Date.now()));
      if (data.kind === "end") {
        engine.current?.play(data.ok ? "happy" : "failed");
        if (!data.seen)
          add({
            key: `answer-${data.id ?? 0}`,
            title: data.ok ? words.current.ready : words.current.failed,
            text: data.title,
            failed: !data.ok,
            conversation: data.id,
            scheduled: false,
            at: Date.now(),
          });
      }
    };
    channel.postMessage({ kind: "hello" } satisfies PetNews);
    return () => channel.close();
  }, [add]);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let current = true;
    store.onEnd = (ended) =>
      engine.current?.play(
        ended.messages.at(-1)?.status === "failed" ? "failed" : "happy",
      );
    void api.listen(store.receive).then((stop) => {
      if (current) dispose = stop;
      else stop();
    });
    return () => {
      current = false;
      dispose?.();
    };
  }, []);

  useEffect(() => {
    if (panel !== "menu") return;
    let dispose: (() => void) | undefined;
    let current = true;
    const close = () => setPanel((now) => (now === "menu" ? null : now));
    void api.onPetAway(close).then((stop) => {
      if (current) dispose = stop;
      else stop();
    });
    window.addEventListener("blur", close);
    return () => {
      current = false;
      dispose?.();
      window.removeEventListener("blur", close);
    };
  }, [panel]);

  const typing = panel !== null || shooting;
  useEffect(() => {
    void api.petTyping(typing).catch(() => {});
  }, [typing]);
  useEffect(() => {
    if (!panel) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector("dialog[open]"))
        setPanel(null);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [panel]);

  const home = async (
    place: Partial<Pick<Handoff, "conversation" | "view" | "settings">> | null,
  ) => {
    if (place)
      leaveHandoff({
        to: "main",
        code: false,
        conversation: null,
        view: null,
        draft: "",
        ...place,
      });
    try {
      await api.petHome();
      setPanel(null);
    } catch (error) {
      report(error);
    }
  };
  const fresh = () => setChatKey(store.create());
  const { due } = reminders;
  const flags = {
    "data-above": side.above || undefined,
    "data-left": side.left || undefined,
  };
  return (
    <div
      ref={root}
      className="gx-pet"
      style={
        { "--by": info.accent, "--room": `${side.room}px` } as CSSProperties
      }
    >
      <div
        ref={sprite}
        className="gx-pet-body"
        data-zone="pet"
        role="button"
        tabIndex={0}
        aria-label={t(`${info.name}: talk`, `${info.name}: поговорить`)}
        aria-expanded={open}
        style={{ backgroundImage: `url(${petArt[info.id]})` }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            toggle.current();
          }
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          settle();
          setPanel("menu");
        }}
      />
      {due && !panel && (
        <section
          key={due.key}
          className="gx-pet-card is-nudge"
          data-zone=""
          role="status"
          {...flags}
        >
          <header>
            <strong title={due.title}>{due.title}</strong>
            <IconButton
              icon="close"
              label={t("Dismiss", "Убрать")}
              onClick={() => reminders.dismiss(due.key)}
            />
          </header>
          {due.text && <p>{due.text}</p>}
          <footer>
            <Button onClick={() => reminders.snooze(due.key)}>
              {t("In 10 minutes", "Через 10 минут")}
            </Button>
            <Button
              tone="primary"
              onClick={() => {
                reminders.dismiss(due.key);
                void home(
                  due.conversation
                    ? {
                        conversation: {
                          id: due.conversation,
                          title: due.text,
                          projectId: null,
                        },
                      }
                    : due.scheduled
                      ? { view: { page: "scheduled" } }
                      : null,
                );
              }}
            >
              {t("Open", "Открыть")}
            </Button>
          </footer>
        </section>
      )}
      {panel === "menu" && (
        <section
          className="gx-pet-card is-menu"
          data-zone=""
          role="menu"
          aria-label={info.name}
          {...flags}
        >
          <MenuItems
            close={() => setPanel((now) => (now === "menu" ? null : now))}
            items={[
              {
                icon: "chat",
                label: t("Talk", "Поговорить"),
                onSelect: () => setPanel("chat"),
              },
              {
                icon: "computer",
                label: t("Show the screen", "Показать экран"),
                onSelect: () => {
                  setPanel("chat");
                  setShooting(true);
                },
              },
              {
                icon: "plus",
                label: t("New conversation", "Новый разговор"),
                onSelect: () => {
                  fresh();
                  setPanel("chat");
                },
              },
              "-",
              {
                icon: "settings",
                label: t("Pet settings", "Настройки питомца"),
                onSelect: () => void home({ settings: "pets" }),
              },
              {
                icon: "close",
                label: t("Hide the pet", "Убрать питомца"),
                onSelect: () => {
                  updatePetSettings({ enabled: false });
                  void api.showPet(false).catch(() => {});
                },
              },
            ]}
          />
        </section>
      )}
      <section
        className="gx-pet-card is-chat"
        data-zone={open ? "" : undefined}
        data-open={open || undefined}
        inert={!open}
        role="dialog"
        aria-label={t(`Chat with ${info.name}`, `Чат с ${info.name}`)}
        {...flags}
      >
        <header>
          <strong>{info.name}</strong>
          <IconButton
            icon="plus"
            label={t("New conversation", "Новый разговор")}
            disabled={!chat?.messages.length}
            onClick={fresh}
          />
          <IconButton
            icon="expand"
            label={t("Open in Genyxo", "Открыть в Genyxo")}
            disabled={!chat?.conversationId}
            onClick={() =>
              void home(
                chat?.conversationId
                  ? {
                      conversation: {
                        id: chat.conversationId,
                        title: chat.title,
                        projectId: chat.projectId,
                      },
                    }
                  : null,
              )
            }
          />
          <IconButton
            icon="close"
            label={t("Close", "Закрыть")}
            onClick={() => setPanel(null)}
          />
        </header>
        {chat && (
          <PetChat
            key={chatKey}
            store={store}
            chat={chat}
            open={open}
            name={info.name}
            shooting={shooting}
            onShooting={setShooting}
            explain={explain}
          />
        )}
      </section>
    </div>
  );
}

export function PetApp() {
  useLayoutEffect(() => {
    document.documentElement.dataset.pet = "";
  }, []);
  return (
    <PreferencesProvider>
      <CrashGuard>
        <FeedbackProvider>
          <Companion />
        </FeedbackProvider>
      </CrashGuard>
      <TooltipLayer />
    </PreferencesProvider>
  );
}
