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
import { petModel, usePetSettings } from "../pet-settings";
import { PreferencesProvider, usePreferences } from "../preferences-context";
import { TooltipLayer } from "../Tooltip";
import { calm } from "../theme";
import {
  Button,
  FeedbackProvider,
  Icon,
  IconButton,
  MenuItems,
  Spinner,
  useFeedback,
} from "../ui";
import { useMicrophoneProblem } from "../microphone-problem";
import { isMac } from "../platform";
import { pictureFile } from "../ScreenPicker";
import { visibleProse } from "../code-agent";
import { VoiceCall } from "../voice-call";
import type { TurnFile } from "../api";
import { useDictation } from "../use-dictation";
import { PetCall, Waves } from "./PetCall";
import { PetChat } from "./PetChat";
import { HandsCard, HandsStage, usePaw } from "./PetHands";
import type { PetMode } from "./PetModeSelect";
import { DueTaskCard } from "./DueTaskCard";
import { PlanCard } from "./PlanCard";
import {
  LessonCard,
  lessonOf,
  RecordBar,
  RecordIntro,
  type Lesson,
} from "./RecordCard";
import { PetTask, type DoneStep } from "./pet-task";
import {
  changeSavedTasks,
  sameTask,
  taskName,
  useSavedTasks,
  withSavedTask,
  type SavedTask,
} from "./saved-tasks";
import { useDueTask } from "./use-due-task";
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
const LANDING = 1_200;
const enough =
  /^(стоп|хватит|остановись|досить|зупинись|stop|halt|para|arrête)[\s.!]*$/i;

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
  const { notify, report } = useFeedback();
  const microphoneProblem = useMicrophoneProblem();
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
  const [call, setCall] = useState<VoiceCall | null>(null);
  const [callProblem, setCallProblem] = useState<string | null>(null);
  const [mode, setMode] = useState<PetMode>("talk");
  const [result, setResult] = useState<Readonly<{
    text: string;
    log: readonly DoneStep[];
    task: Pick<SavedTask, "message" | "mode" | "plan"> | null;
  }> | null>(null);
  const [planning, setPlanning] = useState(false);
  const [awaiting, setAwaiting] = useState(false);
  const asked = useRef<string | null>(null);
  const expect = useCallback((key: string | null) => {
    asked.current = key;
    setAwaiting(key !== null);
  }, []);
  const [cost, setCost] = useState<number | null>(null);
  const saved = useSavedTasks();
  const [offset, setOffset] = useState<readonly [number, number]>([0, 0]);
  const aim = useRef<(goal: Readonly<{ x: number; y: number }>) => void>(
    () => {},
  );
  const [task] = useState(
    () =>
      new PetTask({
        chats: store,
        system: isMac ? "Mac" : "Windows",
        hands: {
          ...api.hands,
          picture: async () =>
            pictureFile(await api.hands.picture(), "screen.jpg"),
        },
        travel: async (target, seen) => {
          setOffset(seen.offset);
          const now = engine.current;
          if (!now || !target) return;
          const { width, height } = now.position();
          const x = target.x - seen.offset[0] + target.width / 2;
          const y = target.y - seen.offset[1] + target.height / 2;
          const reach = Math.min(target.width / 2, 90) + 6;
          const right = x + reach + width < innerWidth;
          const goal = {
            x: right ? x + reach : x - reach - width,
            y: y - height * 0.4,
          };
          aim.current(goal);
          await Promise.race([
            now.fly(goal.x, goal.y),
            new Promise((resolve) => setTimeout(resolve, LANDING)),
          ]);
        },
      }),
  );
  const hand = useSyncExternalStore(task.subscribe, task.snapshot);
  const chat = useSyncExternalStore(store.subscribe, () => store.get(chatKey));
  const reminders = useReminders(engine);
  const spot = useRef(`${pet.x}:${pet.y}`);
  const [seat, setSeat] = useState(0);
  const outside = `${pet.x}:${pet.y}`;
  useZones(root);

  const settle = useCallback((goal?: Readonly<{ x: number; y: number }>) => {
    const now = engine.current?.position();
    if (!now) return;
    const box = { ...now, ...goal };
    const above = box.y - GAP;
    const below = innerHeight - box.y - box.height - GAP;
    const up = above >= PANEL.height || above >= below;
    setSide({
      above: up,
      left: box.x + PANEL.width > innerWidth - 8,
      room: Math.max(220, Math.min(PANEL.height, (up ? above : below) - 8)),
    });
  }, []);
  useEffect(() => {
    aim.current = settle;
  }, [settle]);
  const toggle = useRef(() => {});
  useEffect(() => {
    toggle.current = () => {
      settle();
      if (task.running()) return;
      setResult(null);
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
    const resized = () => settle();
    window.addEventListener("resize", resized);
    return () => {
      window.removeEventListener("resize", resized);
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
  const listening = open || call !== null;
  useEffect(() => {
    engine.current?.setBase(busy ? "think" : listening ? "listen" : "idle");
  }, [busy, listening, seat]);
  useEffect(() => {
    if (!call) return;
    const timer = setInterval(() => {
      if (call.snapshot().phase === "speaking") engine.current?.talk(260);
    }, 180);
    return () => clearInterval(timer);
  }, [call]);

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
    store.onEnd = (ended) => {
      const last = ended.messages.at(-1);
      const failed = last?.status === "failed";
      if (!task.running()) engine.current?.play(failed ? "failed" : "happy");
      if (asked.current !== ended.key) return;
      expect(null);
      if (failed) setPanel("chat");
      else if (last?.status === "done")
        setResult({ text: visibleProse(last.text), log: [], task: null });
    };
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

  const handling = hand.phase !== "off" && hand.phase !== "paused";
  const place = useRef(pet);
  useEffect(() => {
    place.current = pet;
  });
  usePaw(sprite, hand.press, calm);
  useEffect(() => {
    if (!handling) return;
    return () => {
      const now = engine.current;
      if (!now) return;
      const { width, height } = now.position();
      const goal = {
        x: place.current.x * Math.max(0, innerWidth - width),
        y: place.current.y * Math.max(0, innerHeight - height),
      };
      settle(goal);
      void now.fly(goal.x, goal.y);
    };
  }, [handling, settle]);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let current = true;
    void api
      .onHandsTaken(() => task.taken())
      .then((stop) => {
        if (current) dispose = stop;
        else stop();
      });
    return () => {
      current = false;
      dispose?.();
      task.stop();
    };
  }, [task]);
  useEffect(() => () => call?.end(), [call]);
  useEffect(() => {
    if (hand.phase === "asking" || hand.phase === "planning") call?.refresh();
  }, [call, hand.phase]);
  useEffect(() => {
    if (!callProblem) return;
    const timer = setTimeout(() => setCallProblem(null), 7_000);
    return () => clearTimeout(timer);
  }, [callProblem]);

  const spoken = useRef(false);
  const lastTask = useRef<Pick<SavedTask, "message" | "mode"> | null>(null);
  useEffect(() => {
    spoken.current = call !== null;
    task.onDone = () => {
      const { log, plan } = task.snapshot();
      const last = store.get(task.chat)?.messages.at(-1);
      engine.current?.play("happy");
      if (!spoken.current)
        setResult({
          text: visibleProse(last?.text ?? ""),
          log,
          task:
            log.length && lastTask.current
              ? { ...lastTask.current, plan }
              : null,
        });
    };
  }, [call, task]);
  const startTask = (
    message: string,
    files: readonly TurnFile[],
    known?: Readonly<{ key: string; saved: SavedTask; alone: boolean }>,
  ) => {
    const how = known?.saved.mode ?? (mode === "show" ? "show" : "do");
    lastTask.current = { message, mode: how };
    setResult(null);
    setPanel(null);
    setPlanning(false);
    void task.start({
      key: known?.key ?? chatKey,
      message,
      model: petModel(),
      files,
      spoken: spoken.current,
      mode: how,
      plan:
        known?.alone && !known.saved.plan.length
          ? [known.saved.message]
          : known?.saved.plan,
      taught: known?.saved.taught,
    });
  };
  const speech = useRef<(words: string) => boolean>(() => false);
  useEffect(() => {
    speech.current = (words) => {
      if (task.running() && enough.test(words)) {
        task.stop();
        return true;
      }
      if (mode !== "talk") {
        startTask(words, []);
        return true;
      }
      return store.send(chatKey, { message: words, model: petModel() });
    };
  });
  const startCall = () => {
    setPanel(null);
    setResult(null);
    settle();
    const next = new VoiceCall({
      chats: store,
      key: chatKey,
      say: (words) => speech.current(words),
      waiting: () => ["asking", "planning"].includes(task.snapshot().phase),
      ask: t(
        "Look at the card and choose.",
        "Посмотрите на карточку и выберите.",
      ),
      fail: ({ kind, error }) => {
        if (kind === "microphone")
          notify(microphoneProblem(error), { tone: "error" });
        else
          setCallProblem(
            kind === "voice"
              ? t(
                  "The voice is unavailable, replies stay as text.",
                  "Озвучка недоступна, ответы останутся текстом.",
                )
              : explain(error),
          );
      },
    });
    next.subscribe(() => {
      if (next.over) setCall((now) => (now === next ? null : now));
    });
    setCallProblem(null);
    setCall(next);
    void next.start();
  };
  const endCall = () => {
    if (task.snapshot().phase !== "off") task.stop();
    call?.end();
  };
  const mayControl = async () => {
    if (await api.handsAllowed().catch(() => false)) return true;
    notify(
      t(
        "First allow computer control in the pet settings.",
        "Сначала разрешите управление компьютером в настройках питомца.",
      ),
    );
    void home({ settings: "pets" });
    return false;
  };
  const chooseMode = async (next: PetMode) => {
    if (task.snapshot().phase !== "off") task.stop();
    if (next === "talk" || (await mayControl())) setMode(next);
  };
  const runSaved = async (item: SavedTask, alone = false) => {
    if (!(await mayControl())) return;
    const key = store.create();
    setChatKey(key);
    setMode(item.mode);
    startTask(item.message, [], { key, saved: item, alone });
  };
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const teach = async () => {
    if (!(await mayControl())) return;
    if (task.snapshot().phase !== "off") task.stop();
    call?.end();
    setResult(null);
    setPanel(null);
    settle();
    setLesson("intro");
  };
  const record = async () => {
    try {
      await api.record.begin();
      setLesson("on");
    } catch (error) {
      setLesson(null);
      if (error === "access")
        notify(
          t(
            "Allow Genyxo in System Settings → Privacy & Security → Accessibility.",
            "Разрешите Genyxo в «Настройки → Конфиденциальность и безопасность → Универсальный доступ».",
          ),
          { tone: "error" },
        );
      else report(error);
    }
  };
  const say = useRef(t);
  useEffect(() => {
    say.current = t;
  }, [t]);
  const finishLesson = useCallback(async () => {
    const notes = await api.record.end().catch(() => []);
    setLesson(lessonOf(notes, say.current));
  }, []);
  const loseLesson = useCallback(() => setLesson(null), []);
  const saveLesson = (name: string, plan: readonly string[], run: boolean) => {
    const item: SavedTask = {
      id: crypto.randomUUID(),
      name,
      message: name,
      mode: "do",
      plan,
      taught: true,
      when: null,
      next: null,
    };
    changeSavedTasks((list) => withSavedTask(list, item));
    setLesson(null);
    if (run) void runSaved(item);
    else
      notify(
        t(
          "Saved. Start it from my menu.",
          "Сохранено. Запускайте из моего меню.",
        ),
      );
  };
  const keep = result?.task ?? null;
  const kept = keep !== null && saved.some((item) => sameTask(item, keep));
  const toggleSaved = () => {
    if (!keep) return;
    changeSavedTasks((list) =>
      kept
        ? list.filter((item) => !sameTask(item, keep))
        : withSavedTask(list, {
            ...keep,
            id: crypto.randomUUID(),
            name: taskName(keep.message),
            when: null,
            next: null,
          }),
    );
  };

  const released = useRef(false);
  const ear = useDictation({
    onText: (words) => {
      if (mode === "talk") expect(chatKey);
      if (!speech.current(words)) {
        expect(null);
        setPanel("chat");
      }
    },
    onError: (reason) => {
      if (reason === "silent" || reason === "empty")
        notify(t("I did not catch that.", "Не расслышал."));
      else if (typeof reason === "string")
        notify(microphoneProblem(reason), { tone: "error" });
      else report(reason);
    },
  });
  const byKey = useRef<(step: "start" | "finish" | "short") => void>(() => {});
  useEffect(() => {
    byKey.current = (step) => {
      if (step === "start") {
        if (call || ear.state !== "idle") return;
        released.current = false;
        if (task.snapshot().phase !== "off") task.stop();
        if (chat?.active) void store.stop(chatKey);
        settle();
        setPanel(null);
        setResult(null);
        expect(null);
        ear.start();
      } else if (step === "short") ear.cancel();
      else {
        released.current = true;
        ear.finish();
      }
    };
    if (ear.state === "recording" && released.current) ear.finish();
  });
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let current = true;
    void api
      .onPetTalk((step) => byKey.current(step))
      .then((stop) => {
        if (current) dispose = stop;
        else stop();
      });
    return () => {
      current = false;
      dispose?.();
    };
  }, []);
  const hearing = ear.state === "recording" || ear.state === "starting";
  const waiting = !hearing && (ear.state === "working" || awaiting);
  const timed = useDueTask(
    !panel &&
      !call &&
      !lesson &&
      !hearing &&
      !waiting &&
      !chat?.active &&
      hand.phase === "off",
    (item) => void runSaved(item, true),
  );
  useEffect(() => {
    if (hand.phase !== "planning") return;
    let current = true;
    void api.models().then(
      ({ items }) => {
        const id = petModel();
        if (current)
          setCost(items.find((item) => item.id === id)?.creditCost ?? null);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [hand.phase]);

  const typing =
    panel !== null ||
    shooting ||
    (lesson !== null && typeof lesson === "object") ||
    (planning && hand.phase === "planning");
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
  const fresh = () => {
    expect(null);
    task.stop();
    call?.end();
    setResult(null);
    setChatKey(store.create());
  };
  const { due } = reminders;
  const flags = {
    "data-above": side.above || undefined,
    "data-left": side.left || undefined,
  };
  return (
    <>
      <HandsStage
        state={hand}
        offset={offset}
        name={info.name}
        accent={info.accent}
        onStop={() => task.stop("taken")}
      />
      {lesson === "on" && (
        <RecordBar
          accent={info.accent}
          onDone={() => void finishLesson()}
          onLost={loseLesson}
        />
      )}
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
        {!panel && !hearing && !waiting && !(call && hand.phase === "off") && (
          <HandsCard
            state={hand}
            result={
              result && {
                text: result.text,
                log: result.log,
                saved: result.task ? kept : null,
              }
            }
            name={info.name}
            flags={flags}
            onReply={(yes) => task.reply(yes)}
            onNext={() => task.next()}
            onSave={toggleSaved}
            onSchedule={() => void home({ settings: "pets" })}
            onResume={() =>
              void task.resume(t("Go on, please.", "Продолжай, пожалуйста."))
            }
            onSettings={() => {
              task.stop();
              void home({ settings: "pets" });
            }}
            onChat={() => {
              setResult(null);
              setPanel("chat");
            }}
            onClose={() => {
              task.stop();
              setResult(null);
            }}
          />
        )}
        {lesson === "intro" && !panel && (
          <RecordIntro
            name={info.name}
            flags={flags}
            onStart={() => void record()}
            onClose={() => setLesson(null)}
          />
        )}
        {lesson && typeof lesson === "object" && !panel && (
          <LessonCard
            steps={lesson.steps}
            flags={flags}
            onAgain={() => void record()}
            onClose={() => setLesson(null)}
            onSave={saveLesson}
          />
        )}
        {hand.phase === "planning" && !panel && (
          <PlanCard
            steps={hand.plan}
            cost={cost}
            flags={flags}
            onEditing={setPlanning}
            onChoose={(plan) => {
              setPlanning(false);
              task.choose(plan);
            }}
          />
        )}
        {(hearing || waiting) && (
          <>
            {hearing && <Waves meter={ear.meter} phase="hearing" />}
            <p className="gx-pet-say" role="status" {...flags}>
              {hearing ? <Icon name="mic" /> : <Spinner />}
              <span key={String(hearing)}>
                {hearing ? t("Listening", "Слушаю") : t("Thinking", "Думаю")}
              </span>
            </p>
          </>
        )}
        {call && !panel && hand.phase === "off" && (
          <PetCall
            call={call}
            problem={callProblem}
            mode={mode}
            flags={flags}
            onMode={(next) => void chooseMode(next)}
            onEnd={endCall}
          />
        )}
        {timed.task &&
          !panel &&
          !call &&
          !lesson &&
          !result &&
          hand.phase === "off" && (
            <DueTaskCard
              key={timed.task.id}
              task={timed.task}
              late={timed.late}
              soon={timed.soon}
              flags={flags}
              onStart={() => timed.task && timed.start(timed.task)}
              onSnooze={() => timed.task && timed.snooze(timed.task.id)}
              onSkip={() => timed.task && timed.skip(timed.task.id)}
            />
          )}
        {due &&
          !timed.task &&
          !panel &&
          !call &&
          !lesson &&
          !result &&
          hand.phase === "off" && (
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
                call
                  ? {
                      icon: "close",
                      label: t("End the conversation", "Закончить разговор"),
                      onSelect: endCall,
                    }
                  : {
                      icon: "voice",
                      label: t("Talk", "Поговорить"),
                      onSelect: startCall,
                    },
                {
                  icon: "chat",
                  label: t("Write", "Написать"),
                  onSelect: () => setPanel("chat"),
                },
                {
                  icon: "cursor",
                  label: t("Do it for me", "Сделать за меня"),
                  onSelect: () => {
                    void chooseMode("do");
                    setPanel("chat");
                  },
                },
                {
                  icon: "target",
                  label: t("Show me how", "Показать, как"),
                  onSelect: () => {
                    void chooseMode("show");
                    setPanel("chat");
                  },
                },
                {
                  icon: "record",
                  label: t("Teach by showing", "Научить показом"),
                  onSelect: () => void teach(),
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
                ...(saved.length
                  ? [
                      "-" as const,
                      ...saved.slice(0, 3).map((item) => ({
                        icon: "bookmark" as const,
                        label: item.name,
                        onSelect: () => void runSaved(item),
                      })),
                    ]
                  : []),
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
              mode={mode}
              onMode={(next) => void chooseMode(next)}
              onTask={(message, files) => startTask(message, files)}
              onTeach={() => void teach()}
              onSaved={(item) => void runSaved(item)}
              onTalk={startCall}
            />
          )}
        </section>
      </div>
    </>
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
