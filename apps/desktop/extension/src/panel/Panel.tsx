import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { api } from "../../../src/workspace/api";
import { BrowserStrip } from "../../../src/workspace/BrowserSteps";
import { groupTurns } from "../../../src/workspace/chat-work";
import type {
  AccountState,
  Conversation,
  Models,
  OwnModel,
} from "../../../src/workspace/contracts";
import { HomeOrb } from "../../../src/workspace/HomeOrb";
import { usePreferences } from "../../../src/workspace/preferences-context";
import { planWork } from "../../../src/workspace/plan-steps";
import { useSignal } from "../../../src/workspace/signals";
import { calm } from "../../../src/workspace/theme";
import {
  Button,
  IconButton,
  Loading,
  Menu,
  Problem,
  useFeedback,
} from "../../../src/workspace/ui";
import { hear, windowPlace } from "../desk/wire";
import { COMMAND } from "../state";
import { Answer, UserMessage } from "./Messages";
import { Composer, type ComposerHandle } from "./Composer";
import {
  agent,
  chats,
  openTab,
  readNow,
  send,
  showDesktop,
  showTab,
  startDesktop,
  temporary,
  usePanelState,
} from "./desk";
import { History } from "./History";
import { SettingsView } from "./SettingsPage";

const modelKey = "genyxo.panel.model.v1";
const NEAR = 80;
type View = "chat" | "history" | "settings";

function notifyAway(title: string, message: string) {
  if (document.hasFocus() || !readNow().notify) return;
  void chrome.notifications
    .create(`genyxo:${windowPlace()}`, {
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/128.png"),
      title,
      message,
    })
    .catch(() => undefined);
}

function useAccount(ready: boolean) {
  const [account, setAccount] = useState<AccountState>("loading");
  useEffect(() => {
    if (!ready || account === "signed-in") return;
    let current = true;
    const look = () =>
      void api.account("status").then(
        ({ state }) => current && setAccount(state),
        () => {},
      );
    look();
    const timer = setInterval(look, 3_000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [ready, account]);
  const again = useCallback(() => setAccount("loading"), []);
  return [account, again] as const;
}

function useModels(ready: boolean) {
  const [models, setModels] = useState<Models | null>(null);
  const [ownModels, setOwnModels] = useState<readonly OwnModel[]>([]);
  const [model, choose] = useState(
    () => localStorage.getItem(modelKey) ?? "auto",
  );
  useEffect(() => {
    if (!ready) return;
    void api.models().then(setModels, () => {});
    void api.ownKeys().then(
      (keys) => setOwnModels(keys.models),
      () => {},
    );
  }, [ready]);
  const known =
    !models ||
    model === models.auto ||
    models.items.some((item) => item.id === model) ||
    ownModels.some((item) => item.id === model);
  return {
    models,
    ownModels,
    model: known ? model : models.auto,
    setModel: (id: string) => {
      localStorage.setItem(modelKey, id);
      choose(id);
    },
  };
}

export function Panel() {
  const { t } = usePreferences();
  const { notify, report } = useFeedback();
  const { link, front, tabs } = usePanelState();
  const [account, again] = useAccount(link === "ready");
  const ready = link === "ready" && account === "signed-in";
  const choice = useModels(ready);
  const [view, setView] = useState<View>("chat");
  const [chatKey, setChatKey] = useState(() => chats.create());
  const [hidden, setHidden] = useState(false);
  const [withPage, setWithPage] = useState(true);
  const composer = useRef<ComposerHandle>(null);
  const chat = useSyncExternalStore(chats.subscribe, () => chats.get(chatKey));
  const task = useSyncExternalStore(agent.subscribe, () => agent.get(chatKey));

  useEffect(() => {
    agent.words = {
      working: t("Genyxo is working", "Genyxo работает"),
      deciding: t("Your decision is needed", "Нужно ваше решение"),
      yours: t("You are in control", "Вы управляете"),
      done: t("Done", "Готово"),
      thinking: t("Thinking", "Думаю"),
      stop: t("Stop", "Остановить"),
      take: t("Take control", "Взять управление"),
      go: t("Continue", "Продолжить"),
    };
    agent.calm = calm;
  }, [t]);

  const settled = useEffectEvent((id: number | null) => {
    if (id === null) return;
    const key = chats.find(id);
    if (key && temporary.has(key)) temporary.hold(id);
  });
  const ended = useEffectEvent((key: string) => {
    if (agent.holds(key)) return;
    const last = chats.get(key)?.messages.at(-1);
    if (last?.error?.code === "signed-out") again();
    if (last?.status === "done")
      notifyAway("Genyxo", t("Reply ready", "Ответ готов"));
  });
  useEffect(() => {
    chats.onSettled = (id) => settled(id);
    chats.onEnd = ({ key }) => ended(key);
  }, []);
  const asking = task?.phase === "asking" || task?.phase === "hands";
  const asked = useEffectEvent(() =>
    notifyAway(
      t("Waiting for your answer", "Ждёт вашего ответа"),
      task?.ask || task?.note || "Genyxo",
    ),
  );
  useEffect(() => {
    if (asking) asked();
  }, [asking]);

  function depart() {
    const old = chats.get(chatKey);
    if (!old) return;
    if (!temporary.has(chatKey)) return;
    agent.stop(chatKey);
    const { conversationId } = old;
    temporary.mark(chatKey, false);
    if (conversationId === null) return;
    chats.remove(conversationId);
    void temporary.drop(conversationId).catch(report);
  }
  function fresh(secret = false) {
    depart();
    const key = chats.create();
    temporary.mark(key, secret);
    setHidden(secret);
    setChatKey(key);
    setView("chat");
    setWithPage(true);
    composer.current?.focus();
  }
  function open(conversation: Conversation) {
    depart();
    setHidden(false);
    setChatKey(chats.open(conversation));
    setView("chat");
  }
  const obey = useEffectEvent((command: unknown) => {
    if (command === "new-chat") fresh();
    if (command === "dictate" && view === "chat") composer.current?.dictate();
  });
  useEffect(() => hear(COMMAND, (command) => obey(command)), []);
  useEffect(() => {
    if (!chat) setChatKey(chats.create());
  }, [chat]);
  useSignal("artifact-open", () => {
    void showDesktop().catch(report);
    notify(
      t(
        "Files open in Genyxo. Find this chat there.",
        "Файлы открываются в Genyxo. Найдите там этот чат.",
      ),
    );
  });

  async function ship(
    text: string,
    files: Parameters<typeof send>[1]["files"],
  ): Promise<boolean> {
    const page = withPage && front?.usable ? front : null;
    const result = await send(chatKey, {
      text,
      files,
      model: choice.model,
      page,
    });
    if (result === "blind")
      notify(
        t(
          "This page cannot be read. The message was sent without it.",
          "Эту страницу не прочитать. Сообщение ушло без неё.",
        ),
      );
    return result !== "busy";
  }

  const stop = () => {
    if (agent.get(chatKey)) agent.stop(chatKey);
    else void chats.stop(chatKey);
  };
  const busy = Boolean(chat?.active) || (task !== undefined && !asking);
  const empty = !chat?.messages.length && !chat?.conversationId;
  const title =
    view === "history"
      ? t("Chats", "Чаты")
      : view === "settings"
        ? t("Settings", "Настройки")
        : hidden
          ? t("Temporary chat", "Временный чат")
          : chat?.title || t("New chat", "Новый чат");

  return (
    <main
      className="gp-panel"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        if (document.querySelector(".gx-popover:popover-open")) return;
        if (view !== "chat") setView("chat");
        else if (busy) stop();
      }}
    >
      <header className="gp-head">
        {view === "chat" ? (
          <IconButton
            icon="clock"
            label={t("Chats", "Чаты")}
            disabled={!ready}
            onClick={() => setView("history")}
          />
        ) : (
          <IconButton
            icon="back"
            label={t("Back", "Назад")}
            onClick={() => setView("chat")}
          />
        )}
        <h1 title={title}>{title}</h1>
        <IconButton
          icon="compose"
          label={t("New chat", "Новый чат")}
          onClick={() => fresh()}
        />
        <Menu
          className="gx-icon-button"
          label={t("More", "Ещё")}
          trigger={<Dots />}
          items={[
            {
              icon: "eyeOff",
              label: t("Temporary chat", "Временный чат"),
              hint: t(
                "Goes to the trash when you leave it",
                "Уйдёт в корзину, когда вы его закроете",
              ),
              onSelect: () => fresh(true),
            },
            {
              icon: "desktop",
              label: t("Open Genyxo", "Открыть Genyxo"),
              onSelect: () =>
                void (link === "ready" ? showDesktop() : startDesktop()).catch(
                  report,
                ),
            },
            "-",
            {
              icon: "settings",
              label: t("Settings", "Настройки"),
              onSelect: () => setView("settings"),
            },
          ]}
        />
      </header>
      {view === "settings" ? (
        <div className="gp-scroll">
          <SettingsView />
        </div>
      ) : view === "history" ? (
        <History current={chat?.conversationId ?? null} onOpen={open} />
      ) : (
        <>
          {!empty && chat ? (
            <Thread
              key={chatKey}
              chatKey={chatKey}
              onSuggestion={(text) => void ship(text, [])}
            />
          ) : (
            <div className="gp-home">
              <HomeOrb />
              {ready ? (
                <Start
                  hidden={hidden}
                  page={withPage && Boolean(front?.usable)}
                  onPick={(text) => void ship(text, [])}
                />
              ) : (
                <Away link={link} account={account} />
              )}
            </div>
          )}
          <div className="gp-dock">
            {!ready && !empty && <Away link={link} account={account} />}
            <BrowserStrip agent={agent} chatKey={chatKey} onShow={showTab} />
            <Composer
              key={chatKey}
              ref={composer}
              ready={ready}
              running={busy}
              stopping={Boolean(chat?.stopping)}
              page={front}
              withPage={withPage}
              tabs={tabs}
              onPage={setWithPage}
              onSend={ship}
              onStop={stop}
              onMicrophone={() => openTab("panel.html?settings")}
              choice={{
                ...choice,
                onConnect: () => void showDesktop().catch(report),
              }}
            />
          </div>
        </>
      )}
    </main>
  );
}

const Dots = () => (
  <svg className="gx-icon" viewBox="0 0 20 20" aria-hidden="true">
    <path d="M5 10h.01M10 10h.01M15 10h.01" strokeWidth="2.4" />
  </svg>
);

function Start({
  hidden,
  page,
  onPick,
}: {
  hidden: boolean;
  page: boolean;
  onPick: (text: string) => void;
}) {
  const { t } = usePreferences();
  const ideas = page
    ? [
        t("Summarize this page", "Кратко перескажи эту страницу"),
        t("Explain it in simple words", "Объясни это простыми словами"),
        t("What matters most here?", "Что здесь самое важное?"),
      ]
    : [];
  return (
    <>
      <h2>
        {hidden
          ? t("Temporary chat", "Временный чат")
          : t("What shall we do?", "Чем займёмся?")}
      </h2>
      {hidden && (
        <p>
          {t(
            "It goes to the trash as soon as you leave it.",
            "Он уйдёт в корзину, как только вы его закроете.",
          )}
        </p>
      )}
      {ideas.length > 0 && (
        <div className="gp-ideas">
          {ideas.map((idea) => (
            <button key={idea} type="button" onClick={() => onPick(idea)}>
              {idea}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

function Away({
  link,
  account,
}: {
  link: ReturnType<typeof usePanelState>["link"];
  account: AccountState;
}) {
  const { t } = usePreferences();
  const { report } = useFeedback();
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaiting(false), 12_000);
    return () => clearTimeout(timer);
  }, [waiting]);
  if (link === "waiting" || (link === "ready" && account === "loading"))
    return (
      <p role="status">{t("Connecting to Genyxo", "Соединяюсь с Genyxo")}</p>
    );
  const [title, note, action] =
    link === "missing"
      ? [
          t("Connect this browser", "Подключите этот браузер"),
          t(
            "In Genyxo open Settings, Browser and turn on Chrome and Edge.",
            "В Genyxo откройте «Настройки», «Браузер» и включите Chrome и Edge.",
          ),
          t("Check again", "Проверить ещё раз"),
        ]
      : link === "away"
        ? [
            t("Genyxo is closed", "Genyxo закрыт"),
            t(
              "The panel works through Genyxo on this computer.",
              "Панель работает через Genyxo на этом компьютере.",
            ),
            t("Open Genyxo", "Открыть Genyxo"),
          ]
        : account === "offline"
          ? [
              t("No connection", "Нет связи"),
              t("Genyxo is waiting for the internet.", "Genyxo ждёт интернет."),
              t("Open Genyxo", "Открыть Genyxo"),
            ]
          : [
              t("Sign in to Genyxo", "Войдите в Genyxo"),
              t(
                "Sign in once in Genyxo. The panel will pick it up.",
                "Войдите один раз в Genyxo. Панель это подхватит.",
              ),
              t("Open Genyxo", "Открыть Genyxo"),
            ];
  return (
    <section className="gp-away" role="status">
      <h2>{title}</h2>
      <p>{note}</p>
      <Button
        tone="primary"
        busy={waiting && link !== "ready"}
        onClick={() => {
          setWaiting(true);
          void (link === "ready" ? showDesktop() : startDesktop()).catch(
            report,
          );
        }}
      >
        {action}
      </Button>
    </section>
  );
}

function Thread({
  chatKey,
  onSuggestion,
}: {
  chatKey: string;
  onSuggestion: (text: string) => void;
}) {
  const { t } = usePreferences();
  const { report } = useFeedback();
  const chat = useSyncExternalStore(chats.subscribe, () => chats.get(chatKey));
  const messages = chat?.messages;
  const turns = useMemo(() => groupTurns(messages ?? []), [messages]);
  const plans = useMemo(() => planWork(turns), [turns]);
  const area = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const [older, setOlder] = useState(false);
  const last = turns.at(-1);
  const asked = turns.filter(({ kind }) => kind === "user").length;
  useLayoutEffect(() => {
    follow.current = true;
  }, [asked]);
  useLayoutEffect(() => {
    const element = area.current;
    if (element && follow.current) element.scrollTop = element.scrollHeight;
  }, [messages]);
  if (!chat) return null;
  if (!turns.length && chat.load === "loading") return <Loading rows={5} />;
  if (!turns.length && chat.load === "failed")
    return (
      <Problem
        text={t("The chat did not load.", "Чат не загрузился.")}
        onRetry={() => void chats.load(chatKey)}
      />
    );
  return (
    <div
      ref={area}
      className="gp-scroll"
      role="log"
      aria-label={t("Messages", "Сообщения")}
      tabIndex={0}
      onScroll={({ currentTarget: box }) => {
        follow.current =
          box.scrollHeight - box.scrollTop - box.clientHeight < NEAR;
      }}
    >
      <div className="gp-thread">
        {chat.hasMore && (
          <Button
            className="gx-older"
            busy={older}
            onClick={() => {
              const box = area.current;
              const before = box?.scrollHeight ?? 0;
              follow.current = false;
              setOlder(true);
              void chats
                .loadOlder(chatKey)
                .then(() =>
                  requestAnimationFrame(() => {
                    if (box) box.scrollTop += box.scrollHeight - before;
                  }),
                )
                .catch(report)
                .finally(() => setOlder(false));
            }}
          >
            {t("Earlier messages", "Более ранние сообщения")}
          </Button>
        )}
        {turns.map((turn) =>
          turn.kind === "user" ? (
            <UserMessage key={turn.message.key} message={turn.message} />
          ) : (
            <Answer
              key={turn.key}
              chatKey={chatKey}
              turn={turn}
              last={turn === last}
              work={plans.work.get(turn.message.key)}
              moved={plans.moved.has(turn.message.key)}
              onSuggestion={onSuggestion}
            />
          ),
        )}
      </div>
    </div>
  );
}
