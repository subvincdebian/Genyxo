import { useCallback, useEffect, useState } from "react";
import { menuGroups } from "../native-workspace/menu-items";
import { supportUrl } from "../native-workspace/product-help";
import { api } from "./api";
import { usePreferences } from "./preferences-context";
import {
  fileTreeKey,
  goFileKey,
  keyOf,
  sidePanelKey,
  wideKey,
} from "./shortcuts";
import { Button, CopyButton, Dialog, Loading, Problem } from "./ui";
import { checkUpdate, downloadUpdate, useUpdate } from "./update-store";
import { isMac } from "./platform";

export type MenuDialogId =
  | "browser"
  | "shortcuts"
  | "release-notes"
  | "troubleshoot"
  | "feedback"
  | "update";

export function webAddress(value: string): string | null {
  const typed = value.trim();
  if (!typed || /\s/.test(typed)) return null;
  const local = /^(?:https?:\/\/)?(?:localhost|127\.0\.0\.1)(?=[:/?#]|$)/i.test(
    typed,
  );
  try {
    const url = new URL(
      /^[a-z][a-z\d+.-]*:\/\//i.test(typed)
        ? typed
        : `${local ? "http" : "https"}://${typed}`,
    );
    return (url.protocol === "https:" || (url.protocol === "http:" && local)) &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function Browser({ close }: { close: () => void }) {
  const { t, explain } = usePreferences();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const url = webAddress(value);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!url)
          setError(
            t(
              "Enter an https address or a localhost page.",
              "Нужен адрес https или страница localhost.",
            ),
          );
        else
          api
            .openLink(url)
            .then(close, (failure: unknown) => setError(explain(failure)));
      }}
    >
      <input
        className="gx-input"
        data-autofocus
        value={value}
        maxLength={2_000}
        spellCheck={false}
        placeholder="localhost:3000"
        aria-label={t("Address", "Адрес")}
        onChange={(event) => {
          setValue(event.target.value);
          setError(null);
        }}
      />
      {error && (
        <p className="gx-field-error" role="alert">
          {error}
        </p>
      )}
      <p className="gx-dialog-text">
        {t(
          "The page opens in your default browser.",
          "Страница откроется в вашем обычном браузере.",
        )}
      </p>
      <footer className="gx-dialog-actions">
        <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
        <Button tone="primary" type="submit" disabled={!value.trim()}>
          {t("Open", "Открыть")}
        </Button>
      </footer>
    </form>
  );
}

function Shortcuts() {
  const { t } = usePreferences();
  return (
    <div className="gx-shortcuts">
      {menuGroups.map((group) => {
        const rows = group.rows.filter(
          (row) => row !== "-" && keyOf(row.id, row.key),
        );
        return rows.length ? (
          <section key={group.id}>
            <h3>{t(group.en, group.ru)}</h3>
            <dl>
              {rows.map(
                (row) =>
                  row !== "-" && (
                    <div key={row.id}>
                      <dt>{t(row.en, row.ru)}</dt>
                      <dd>
                        <kbd>{keyOf(row.id, row.key)}</kbd>
                      </dd>
                    </div>
                  ),
              )}
              {group.id === "view" &&
                (
                  [
                    [t("Side panel", "Боковая панель"), sidePanelKey],
                    [
                      t("Expand the side panel", "Развернуть боковую панель"),
                      wideKey,
                    ],
                    [t("Dictate", "Диктовка"), keyOf("dictate")],
                    [t("Go to file", "Перейти к файлу"), goFileKey],
                    [t("File tree", "Дерево файлов"), fileTreeKey],
                  ] as const
                ).map(([name, key]) => (
                  <div key={key}>
                    <dt>{name}</dt>
                    <dd>
                      <kbd>{key}</kbd>
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
        ) : null;
      })}
    </div>
  );
}

function ReleaseNotes() {
  const { t } = usePreferences();
  const versions = [
    {
      version: "0.6.0",
      items: [
        t(
          "A browser right beside the chat: Genyxo opens pages and does the steps while you watch.",
          "Браузер рядом с чатом: Genyxo открывает страницы и делает шаги, а вы всё видите.",
        ),
        t(
          "Browser, files, terminal and changes are tabs in the side panel, and every chat keeps its own.",
          "Браузер, файлы, терминал и изменения теперь вкладки боковой панели, у каждого чата свои.",
        ),
        t(
          "Auto picks the model for each message: Cheaper, Balanced or Smarter.",
          "Auto подбирает модель для каждого сообщения: дешевле, баланс или умнее.",
        ),
        t(
          "Big tasks start with a short plan. Nothing is built until you agree.",
          "Большие задачи начинаются с короткого плана. Ничего не делается без вашего согласия.",
        ),
        t(
          "Write the next message while Genyxo is answering: it waits in a queue.",
          "Пишите следующее сообщение, пока Genyxo отвечает: оно подождёт в очереди.",
        ),
        t(
          "New models from Claude, OpenAI, Gemini, Grok, Meta and others.",
          "Новые модели от Claude, OpenAI, Gemini, Grok, Meta и других.",
        ),
        t(
          "The app is now called simply Genyxo. Your account, chats and settings stay.",
          "Приложение теперь называется просто Genyxo. Аккаунт, чаты и настройки остаются.",
        ),
      ],
    },
    {
      version: "0.5.1",
      items: [
        t(
          "The model menu in the message box has groups, icons, search, favourites and prices.",
          "Меню моделей в поле ввода: группы, иконки, поиск, избранное и цены.",
        ),
        t(
          "Deleted chats, projects and files can be brought back for 30 days: Settings, Data.",
          "Удалённые чаты, проекты и файлы можно вернуть в течение 30 дней: «Настройки», «Данные».",
        ),
        t(
          "Select several projects, files or tasks and act on them at once.",
          "Выделите несколько проектов, файлов или задач и действуйте сразу со всеми.",
        ),
        t(
          "Every scheduled task keeps a history of its runs.",
          "У каждой задачи по расписанию есть история запусков.",
        ),
      ],
    },
    {
      version: "0.5.0",
      items: [
        t(
          "Talk to the pet one on one: right-click it and choose Talk.",
          "Говорите с питомцем один на один: нажмите на него правой кнопкой и выберите «Поговорить».",
        ),
        t(
          "The pet can do things on the computer for you. Turn it on in the pet settings.",
          "Питомец может делать дела на компьютере за вас. Включите это в настройках питомца.",
        ),
        t(
          "It can also show you how: it points at the right button and you click.",
          "Он может и показать, как: укажет нужную кнопку, а нажмёте вы.",
        ),
        t(
          "Long tasks start with a plan, and good ones can be saved.",
          "Длинные задачи начинаются с плана, а удачные можно сохранить.",
        ),
        t(
          "Saved pet tasks can start on a schedule.",
          "Сохранённые задачи питомца могут запускаться по расписанию.",
        ),
        t(
          "Select text in any program and press your keys to rewrite, translate or explain it. Turn it on in Settings.",
          "Выделите текст в любой программе и нажмите свои клавиши, чтобы переписать, перевести или объяснить его. Включите это в настройках.",
        ),
        t(
          "Record a meeting: Genyxo writes the conversation down and makes a summary with a to-do list. Look in “More”.",
          "Запись встречи: Genyxo запишет разговор текстом и сделает итог со списком дел. Ищите в «Ещё».",
        ),
        t(
          "Charts, boards and mock-ups are files too: ask for one or draw it yourself, then save it as PNG or PDF.",
          "Графики, доски и макеты теперь тоже файлы: попросите или нарисуйте сами и сохраните в PNG или PDF.",
        ),
        t(
          "“My files” in the + menu answers from documents in your folders. The index stays on the computer.",
          "«Мои файлы» в меню + отвечает по документам из ваших папок. Указатель остаётся на компьютере.",
        ),
        t(
          "Teach the pet by showing: do the task once, check the steps and let it repeat them.",
          "Научите питомца показом: сделайте задачу один раз, проверьте шаги, и он их повторит.",
        ),
        t(
          "Start a message on one device and finish it on another: drafts and the open chat move with you.",
          "Начните сообщение на одном устройстве и закончите на другом: черновики и открытый чат переходят за вами.",
        ),
      ],
    },
    {
      version: "0.4.0",
      items: [
        t(
          "Genyxo now runs on Mac. It is a beta: tell us if something goes wrong.",
          "Genyxo теперь работает на Mac. Это бета: напишите нам, если что-то пойдёт не так.",
        ),
        t(
          "Lists and headings in documents keep your place while you type.",
          "Списки и заголовки в документах больше не сбивают место ввода.",
        ),
      ],
    },
    {
      version: "0.3.0",
      items: [
        t(
          "Ask for a document, a spreadsheet or slides: Genyxo makes the file, and you edit it next to the chat.",
          "Попросите документ, таблицу или презентацию: Genyxo сделает файл, а вы правите его рядом с чатом.",
        ),
        t(
          "Download files as PDF, Word, Excel and PowerPoint.",
          "Файлы скачиваются в PDF, Word, Excel и PowerPoint.",
        ),
        t(
          "All settings are now in the app, along with the pet, themes and work from your phone.",
          "Все настройки теперь в приложении, а ещё питомец, темы и работа с телефона.",
        ),
        t(
          "Create files, tasks and projects with the plus in the sidebar.",
          "Файлы, задачи и проекты создаются плюсом в боковой панели.",
        ),
        t(
          "Your name, photo and credits are in the sidebar.",
          "Имя, фото и кредиты видны в боковой панели.",
        ),
      ],
    },
    {
      version: "0.2.0",
      items: [
        t(
          "Updates arrive inside the app. You stay signed in and return to the same chat.",
          "Обновления приходят прямо в приложение. Вход сохраняется, открывается тот же чат.",
        ),
        t(
          "Access lasts 30 days and does not depend on signing out of the website.",
          "Доступ действует 30 дней и не зависит от выхода на сайте.",
        ),
        t(
          "Declining on the website is seen by the app at once.",
          "Отказ на сайте приложение видит сразу.",
        ),
        t(
          "A Try again button wherever loading can fail.",
          "Кнопка «Повторить» везде, где загрузка может сорваться.",
        ),
      ],
    },
    {
      version: "0.1.0",
      items: [
        t(
          "Chats, projects, library, schedule and plugins in one window.",
          "Чаты, проекты, библиотека, расписание и плагины в одном окне.",
        ),
        t(
          "Code: work with a folder on this computer, with a confirmation for every edit and command.",
          "Code: работа с папкой на компьютере, каждая правка и команда с подтверждением.",
        ),
        t(
          "Switch between Genyxo and Code in the sidebar.",
          "Переключатель Genyxo и Code в боковой панели.",
        ),
        t(
          "Application menu, side chat, split view and a second window.",
          "Меню приложения, боковой чат, разделение экрана и второе окно.",
        ),
      ],
    },
  ];
  return (
    <div className="gx-dialog-text">
      {versions.map(({ version, items }) => (
        <section key={version}>
          <h3>{version}</h3>
          <ul>
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Troubleshoot() {
  const { t, explain } = usePreferences();
  const [facts, setFacts] = useState<
    readonly (readonly [string, string])[] | null
  >(null);
  useEffect(() => {
    let current = true;
    const ready = t("Working", "Работает");
    const check = (work: Promise<unknown>) =>
      work.then(
        () => ready,
        (error: unknown) => explain(error),
      );
    void Promise.all([
      api.version().catch(() => ""),
      check(api.profile()),
      check(api.models()),
      check(api.conversations({})),
    ]).then(
      ([version, account, models, chats]) =>
        current &&
        setFacts([
          [t("Version", "Версия"), version || "—"],
          isMac
            ? [
                "WebKit",
                /WebKit\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? "—",
              ]
            : [
                "WebView2",
                /Edg\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? "—",
              ],
          [t("Account", "Аккаунт"), account],
          [t("Models", "Модели"), models],
          [t("Chats", "Чаты"), chats],
        ]),
    );
    return () => {
      current = false;
    };
  }, [explain, t]);
  if (!facts) return <Loading rows={5} shape="facts" />;
  return (
    <>
      <dl className="gx-facts">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <footer className="gx-dialog-actions">
        <CopyButton
          value={() =>
            facts.map(([name, value]) => `${name}: ${value}`).join("\n")
          }
        />
      </footer>
    </>
  );
}

function Feedback({ close }: { close: () => void }) {
  const { t } = usePreferences();
  const [value, setValue] = useState("");
  const [failed, setFailed] = useState(false);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        navigator.clipboard
          .writeText(value.trim())
          .then(() => api.openLink(supportUrl))
          .then(close, () => setFailed(true));
      }}
    >
      <textarea
        className="gx-input"
        data-autofocus
        rows={6}
        value={value}
        maxLength={4_000}
        placeholder={t(
          "What happened or what is missing?",
          "Что случилось или чего не хватает?",
        )}
        aria-label={t("Feedback", "Отзыв")}
        onChange={(event) => setValue(event.target.value)}
      />
      <p className="gx-dialog-text">
        {t(
          "The text is copied and the support page opens. Paste it there to send.",
          "Текст скопируется, и откроется страница поддержки. Вставьте его там, чтобы отправить.",
        )}
      </p>
      {failed && (
        <p className="gx-field-error" role="alert">
          {t(
            "Could not open the support page.",
            "Не удалось открыть страницу поддержки.",
          )}
        </p>
      )}
      <footer className="gx-dialog-actions">
        <Button onClick={close}>{t("Cancel", "Отмена")}</Button>
        <Button tone="primary" type="submit" disabled={!value.trim()}>
          {t("Copy and open", "Скопировать и открыть")}
        </Button>
      </footer>
    </form>
  );
}

function Update({ close }: { close: () => void }) {
  const { t, explain } = usePreferences();
  const [version, setVersion] = useState("");
  useEffect(() => {
    void api.version().then(setVersion, () => {});
  }, []);
  const update = useUpdate();
  const [problem, setProblem] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const check = useCallback(() => {
    setProblem(null);
    checkUpdate().then(
      () => setChecked(true),
      (error: unknown) => setProblem(explain(error)),
    );
  }, [explain]);
  const disabled = update.state === "disabled";
  useEffect(() => {
    if (!disabled) check();
  }, [check, disabled]);
  if (problem !== null) return <Problem text={problem} onRetry={check} />;
  return (
    <>
      <p className="gx-dialog-text" role="status">
        {t(
          `Version ${version} is installed.`,
          `Установлена версия ${version}.`,
        )}{" "}
        {disabled
          ? t(
              "This build does not receive updates.",
              "Эта сборка не получает обновления.",
            )
          : update.version
            ? t(
                `Version ${update.version} is available.`,
                `Доступна версия ${update.version}.`,
              )
            : update.state === "checking" || !checked
              ? t("Checking for updates…", "Проверяю обновления…")
              : t("This is the latest version.", "Это последняя версия.")}
      </p>
      {(update.state === "available" || update.state === "failed") && (
        <footer className="gx-dialog-actions">
          <Button
            tone="primary"
            onClick={() => {
              void downloadUpdate().catch(() => {});
              close();
            }}
          >
            {t("Download", "Загрузить")}
          </Button>
        </footer>
      )}
    </>
  );
}

export function MenuDialog({
  id,
  onClose,
}: {
  id: MenuDialogId;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const titles: Readonly<Record<MenuDialogId, string>> = {
    browser: t("Open in browser", "Открыть в браузере"),
    shortcuts: t("Keyboard shortcuts", "Сочетания клавиш"),
    "release-notes": t("Changelog", "История изменений"),
    troubleshoot: t("Troubleshooting", "Диагностика"),
    feedback: t("Send feedback", "Отправить отзыв"),
    update: t("Updates", "Обновления"),
  };
  return (
    <Dialog
      title={titles[id]}
      className={id === "shortcuts" ? "is-wide" : "is-small"}
      onClose={onClose}
    >
      {(close) => (
        <>
          {id === "browser" && <Browser close={close} />}
          {id === "shortcuts" && <Shortcuts />}
          {id === "release-notes" && <ReleaseNotes />}
          {id === "troubleshoot" && <Troubleshoot />}
          {id === "feedback" && <Feedback close={close} />}
          {id === "update" && <Update close={close} />}
        </>
      )}
    </Dialog>
  );
}
