import { useMemo, useSyncExternalStore } from "react";
import { readBrowserSteps, type BrowserStep } from "./browser-agent";
import { shownAddress } from "./browser-address";
import {
  browserStepKey,
  type BrowserAgent,
  type HandsReason,
} from "./browser-task";
import type { Message } from "./chat-state";
import { usePreferences } from "./preferences-context";
import { Button, Icon, IconButton, Spinner, type IconName } from "./ui";
import "./browser.css";

const icons: Readonly<Record<BrowserStep["tool"], IconName>> = {
  open: "globe",
  click: "cursor",
  hover: "cursor",
  type: "pencil",
  select: "list",
  press: "key",
  scroll: "arrowDown",
  wait: "clock",
  back: "back",
  forward: "forward",
  reload: "retry",
  look: "search",
  tab: "window",
  close: "close",
  user: "person",
  invalid: "info",
};

export function BrowserStrip({
  agent,
  chatKey,
  onShow,
}: {
  agent: BrowserAgent;
  chatKey: string;
  onShow: (tab: string) => void;
}) {
  const { t } = usePreferences();
  const task = useSyncExternalStore(agent.subscribe, () =>
    agent.get(chatKey),
  );
  if (!task) return null;
  const { phase, note, ask, tab, site } = task;
  const reasons: Readonly<Record<HandsReason, string>> = {
    taken: t("You are in control", "Вы управляете"),
    limit: t(
      "Many steps are done. Continue?",
      "Сделано много шагов. Продолжить?",
    ),
    private: t(
      "Fill in the private field yourself, then continue",
      "Заполните личное поле сами и продолжите",
    ),
    file: t(
      "Choose the file yourself, then continue",
      "Выберите файл сами и продолжите",
    ),
    closed: t(
      "Banks and password managers are only for you",
      "Банки и менеджеры паролей открываете только вы",
    ),
    asked: t("Your turn", "Ваш ход"),
    failed: t("Something went wrong", "Что-то пошло не так"),
  };
  const title =
    phase === "asking"
      ? site
        ? t(`Allow Genyxo to act on ${site}?`, `Разрешить Genyxo действовать на ${site}?`)
        : t("Allow this step?", "Разрешить этот шаг?")
      : phase === "hands"
        ? reasons[task.hands ?? "taken"]
        : t("Genyxo is working in the browser", "Genyxo работает в браузере");
  return (
    <section
      className="gx-browser-strip"
      data-phase={phase}
      aria-label={t("Work in the browser", "Работа в браузере")}
    >
      <i className="gx-browser-orb" aria-hidden="true" />
      <div role={phase === "asking" ? "alert" : "status"}>
        <strong>{title}</strong>
        {(phase === "asking" ? ask : note) && (
          <p key={note}>{phase === "asking" ? ask : note}</p>
        )}
      </div>
      {tab && (
        <IconButton
          icon="globe"
          label={t("Show the page", "Показать страницу")}
          onClick={() => onShow(tab)}
        />
      )}
      {phase === "asking" ? (
        <>
          <Button onClick={() => agent.reply(chatKey, false)}>
            {t("No", "Нет")}
          </Button>
          {site && (
            <Button onClick={() => agent.always(chatKey)}>
              {t("Always here", "Всегда на этом сайте")}
            </Button>
          )}
          <Button
            tone="primary"
            onClick={() => agent.reply(chatKey, true)}
          >
            {t("Allow", "Разрешить")}
          </Button>
        </>
      ) : phase === "hands" ? (
        <>
          <Button onClick={() => agent.stop(chatKey)}>
            {t("Finish", "Закончить")}
          </Button>
          <Button tone="primary" onClick={() => agent.resume(chatKey)}>
            {t("Continue", "Продолжить")}
          </Button>
        </>
      ) : (
        <>
          <Button onClick={() => agent.take(chatKey)}>
            {t("Take control", "Взять управление")}
          </Button>
          <IconButton
            icon="stop"
            label={t("Stop", "Остановить")}
            onClick={() => agent.stop(chatKey)}
          />
        </>
      )}
    </section>
  );
}

export function BrowserSteps({
  agent,
  message,
}: {
  agent: BrowserAgent;
  message: Message;
}) {
  const { t } = usePreferences();
  const steps = useMemo(() => readBrowserSteps(message.text), [message.text]);
  const marks = useSyncExternalStore(
    agent.subscribe,
    agent.steps,
  );
  if (!steps.length) return null;
  const names: Readonly<Record<BrowserStep["tool"], string>> = {
    open: t("Opening", "Открытие"),
    click: t("Click", "Нажатие"),
    hover: t("Pointing", "Наведение"),
    type: t("Typing", "Ввод"),
    select: t("Choice", "Выбор"),
    press: t("Key", "Клавиша"),
    scroll: t("Scrolling", "Прокрутка"),
    wait: t("Waiting", "Ожидание"),
    back: t("Back", "Назад"),
    forward: t("Forward", "Вперёд"),
    reload: t("Reload", "Обновить"),
    look: t("Reading the page", "Чтение страницы"),
    tab: t("Tab", "Вкладка"),
    close: t("Close the tab", "Закрыть вкладку"),
    user: t("Your part", "Ваша часть"),
    invalid: t("Unclear action", "Непонятное действие"),
  };
  return (
    <div className="gx-steps">
      {steps.map((step, index) => {
        const mark = marks[browserStepKey(message, index)];
        const place =
          typeof step.act.url === "string" ? shownAddress(step.act.url) : "";
        return (
          <div
            key={index}
            className="gx-step"
            data-state={mark?.state ?? "past"}
          >
            <div className="gx-step-head">
              <Icon name={icons[step.tool]} />
              <span>{step.note || names[step.tool]}</span>
              <code>{place}</code>
              <span className="gx-step-state" title={mark?.note || undefined}>
                {mark?.state === "running" && <Spinner />}
                {mark?.state === "done" && <Icon name="check" />}
                {mark?.state === "person" && t("You", "Вы")}
                {mark?.state === "failed" && t("Failed", "Ошибка")}
                {mark?.state === "declined" && t("Rejected", "Отклонено")}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
