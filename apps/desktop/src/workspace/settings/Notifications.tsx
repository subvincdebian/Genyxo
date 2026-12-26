import { useRef, useState, type ReactNode } from "react";
import {
  NOTIFICATION_CATEGORIES,
  type NotificationCategory,
} from "@/shared/lib/notification-settings";
import { DEFAULT_INTERACTIONS } from "@/shared/lib/interaction-settings";
import { api } from "../api";
import { chime } from "../audio";
import { updateInteractions, useInteractions } from "../interactions";
import { announce } from "../notices";
import {
  changeOwn,
  MAX_TONE,
  noticeKinds,
  ownDefaults,
  tones,
  useOwn,
  type NoticeKindId,
} from "../own-settings";
import { usePreferences } from "../preferences-context";
import { Button, IconButton, Switch, useFeedback } from "../ui";
import { ResetAll, Section, Select, Setting } from "./parts";
import { SyncNote } from "./SyncNote";
import { QuietHours } from "./Wellbeing";

const isLocal = (id: NoticeKindId): id is "asks" | "tasks" =>
  id === "asks" || id === "tasks";
const toggled = (
  list: readonly NoticeKindId[],
  id: NoticeKindId,
  on: boolean,
) => (on ? [...list, id] : list.filter((item) => item !== id));

const dataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

function Tone() {
  const { t } = usePreferences();
  const { notify, report } = useFeedback();
  const own = useOwn();
  const input = useRef<HTMLInputElement>(null);
  const label = t("Sound", "Мелодия");
  const names: Readonly<Record<(typeof tones)[number], string>> = {
    bell: t("Bell", "Колокольчик"),
    drop: t("Drop", "Капля"),
    wood: t("Wood", "Дерево"),
    spark: t("Spark", "Искра"),
    own: own.ownTone?.name ?? t("Your sound", "Свой звук"),
  };
  const play = (id: string) =>
    void chime(id, own.ownTone?.data).catch((error: unknown) => report(error));
  async function choose(file: File) {
    const data = await dataUrl(file);
    const saved =
      data.length <= MAX_TONE &&
      changeOwn({ tone: "own", ownTone: { name: file.name, data } });
    if (!saved) {
      notify(
        t(
          "The sound is too long. Choose a file up to 280 KB.",
          "Звук слишком длинный. Выберите файл до 280 КБ.",
        ),
        { tone: "error" },
      );
      return;
    }
    await chime("own", data);
  }
  return (
    <Setting id="tone" label={label}>
      <span className="gx-value">
        <IconButton
          icon="play"
          label={t("Listen", "Послушать")}
          onClick={() => play(own.tone)}
        />
        <Select
          label={label}
          value={own.tone}
          onChange={(tone) => {
            changeOwn({ tone });
            play(tone);
          }}
          options={tones
            .filter((id) => id !== "own" || own.ownTone)
            .map((id) => ({ id: id as string, label: names[id] }))}
        />
        <Button onClick={() => input.current?.click()}>
          {t("Your file", "Свой файл")}
        </Button>
        <input
          ref={input}
          type="file"
          hidden
          accept="audio/mpeg,audio/wav,audio/ogg,audio/webm,audio/mp4"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file)
              choose(file).catch(() =>
                notify(
                  t(
                    "This sound could not be played.",
                    "Не удалось проиграть этот звук.",
                  ),
                  { tone: "error" },
                ),
              );
          }}
        />
      </span>
    </Setting>
  );
}

export function Notifications() {
  const { t } = usePreferences();
  const { report, notify } = useFeedback();
  const { settings } = useInteractions();
  const own = useOwn();
  const [testing, setTesting] = useState(false);
  const { notifications } = settings;
  const names: Readonly<Record<NoticeKindId, readonly [string, string]>> = {
    responses: [
      t("Answers", "Ответы"),
      t(
        "An answer or agent task is finished while you are in another window",
        "Ответ или задача агента готовы, пока вы в другом окне",
      ),
    ],
    asks: [
      t("Questions and permissions", "Вопросы и разрешения"),
      t(
        "The agent stopped and is waiting for your decision",
        "Агент остановился и ждёт вашего решения",
      ),
    ],
    tasks: [
      t("Background commands", "Фоновые команды"),
      t("A command finished or failed", "Команда закончилась или упала"),
    ],
    scheduled: [
      t("Scheduled tasks", "Запланированные задачи"),
      t(
        "A task finished or could not run",
        "Задача выполнена или не запустилась",
      ),
    ],
    support: [
      t("Support replies", "Ответы поддержки"),
      t("Our team answered your request", "Команда ответила на ваше обращение"),
    ],
    billing: [
      t("Balance and purchases", "Баланс и покупки"),
      t(
        "Payments, receipts and added credits",
        "Платежи, чеки и начисленные кредиты",
      ),
    ],
    security: [
      t("Security", "Безопасность"),
      t("Sign-ins from a new device", "Входы с нового устройства"),
    ],
    product: [
      t("Genyxo news", "Новости Genyxo"),
      t(
        "New models, tools and features",
        "Новые модели, инструменты и функции",
      ),
    ],
  };
  const setAccount = (
    id: NotificationCategory,
    channel: "push" | "email",
    value: boolean,
  ) =>
    updateInteractions({
      notifications: {
        ...notifications,
        categories: {
          ...notifications.categories,
          [id]: { ...notifications.categories[id], [channel]: value },
        },
      },
    });
  const banner = t("Windows", "Windows");
  const sounds = t("Sound", "Звук");
  const flash = t("Taskbar", "Панель задач");
  const email = t("Email", "Почта");
  const sound = t("Notification sound", "Звук уведомления");
  const quiet = t(
    "Hold notifications in quiet hours",
    "Не показывать уведомления в тихие часы",
  );
  const wait = () => new Promise((resolve) => setTimeout(resolve, 3_000));
  async function test() {
    setTesting(true);
    notify(
      t(
        "Switch to another window. The notification will come in 3 seconds.",
        "Переключитесь в другое окно. Уведомление придёт через 3 секунды.",
      ),
    );
    try {
      await wait();
      void api.flash().catch(() => {});
      await announce(
        "test",
        "Genyxo",
        t("This is how a notification looks.", "Так выглядит уведомление."),
      );
    } catch (error) {
      report(error, () => void test());
    } finally {
      setTesting(false);
    }
  }
  const cell = (key: string, column: string, content: ReactNode) => (
    <td key={key} data-label={column}>
      {content}
    </td>
  );
  return (
    <>
      <Section title={t("What to notify about", "О чём сообщать")}>
        <table className="gx-channels" data-setting="notices">
          <thead>
            <tr>
              <th />
              {[banner, sounds, flash, email].map((name) => (
                <th key={name} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {noticeKinds.map((id) => {
              const [name, about] = names[id];
              const channels = isLocal(id)
                ? ["push"]
                : (NOTIFICATION_CATEGORIES.find((item) => item.id === id)
                    ?.channels ?? []);
              const shown = isLocal(id)
                ? own.banner[id]
                : notifications.categories[id].push;
              return (
                <tr key={id}>
                  <th scope="row">
                    {name}
                    <small>{about}</small>
                  </th>
                  {cell(
                    "push",
                    banner,
                    channels.includes("push") && (
                      <Switch
                        label={`${name}: ${banner}`}
                        checked={shown}
                        onChange={(value) => {
                          if (isLocal(id))
                            changeOwn({
                              banner: { ...own.banner, [id]: value },
                            });
                          else setAccount(id, "push", value);
                        }}
                      />
                    ),
                  )}
                  {cell(
                    "sound",
                    sounds,
                    channels.includes("push") && (
                      <Switch
                        label={`${name}: ${sounds}`}
                        checked={
                          shown &&
                          notifications.sound &&
                          !own.silent.includes(id)
                        }
                        disabled={!shown || !notifications.sound}
                        onChange={(value) =>
                          changeOwn({ silent: toggled(own.silent, id, !value) })
                        }
                      />
                    ),
                  )}
                  {cell(
                    "flash",
                    flash,
                    channels.includes("push") && (
                      <Switch
                        label={`${name}: ${flash}`}
                        checked={own.flash.includes(id)}
                        onChange={(value) =>
                          changeOwn({ flash: toggled(own.flash, id, value) })
                        }
                      />
                    ),
                  )}
                  {cell(
                    "email",
                    email,
                    !isLocal(id) && channels.includes("email") && (
                      <Switch
                        label={`${name}: ${email}`}
                        checked={notifications.categories[id].email}
                        onChange={(value) => setAccount(id, "email", value)}
                      />
                    ),
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Section>
      <Section>
        <Setting id="notice-sound" label={sound}>
          <Switch
            label={sound}
            checked={notifications.sound}
            onChange={(value) =>
              updateInteractions({
                notifications: { ...notifications, sound: value },
              })
            }
          />
        </Setting>
        {notifications.sound && <Tone />}
        <Setting label={t("Check", "Проверка")}>
          <Button icon="bell" busy={testing} onClick={() => void test()}>
            {t("Send a test one", "Отправить пробное")}
          </Button>
        </Setting>
      </Section>
      <Section>
        <Setting id="quiet-notices" label={quiet}>
          <Switch
            label={quiet}
            checked={own.quietNotices}
            onChange={(value) => changeOwn({ quietNotices: value })}
          />
        </Setting>
        {own.quietNotices && (
          <Setting label={t("Always let through", "Пропускать всегда")} tall>
            <span className="gx-picks">
              {noticeKinds.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={own.loud.includes(id)}
                  onClick={() =>
                    changeOwn({
                      loud: toggled(own.loud, id, !own.loud.includes(id)),
                    })
                  }
                >
                  {names[id][0]}
                </button>
              ))}
            </span>
          </Setting>
        )}
      </Section>
      {own.quietNotices && <QuietHours />}
      <SyncNote />
      <ResetAll
        onReset={() => {
          updateInteractions({
            notifications: DEFAULT_INTERACTIONS.notifications,
          });
          const {
            tone,
            silent,
            flash: icons,
            loud,
            quietNotices,
          } = ownDefaults;
          changeOwn({
            tone,
            silent,
            flash: icons,
            loud,
            quietNotices,
            banner: ownDefaults.banner,
          });
        }}
      />
    </>
  );
}
