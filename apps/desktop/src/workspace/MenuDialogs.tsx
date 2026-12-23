import { useEffect, useState } from "react";
import { menuGroups } from "../native-workspace/menu-items";
import { supportUrl } from "../native-workspace/product-help";
import { api } from "./api";
import { usePreferences } from "./preferences-context";
import { fileTreeKey, goFileKey, sidePanelKey } from "./shortcuts";
import { Button, CopyButton, Dialog, Loading } from "./ui";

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
        const rows = group.rows.filter((row) => row !== "-" && row.key);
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
                        <kbd>{row.key}</kbd>
                      </dd>
                    </div>
                  ),
              )}
              {group.id === "view" &&
                (
                  [
                    [t("Side panel", "Правая панель"), sidePanelKey],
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
  const items = [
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
  ];
  return (
    <div className="gx-dialog-text">
      <h3>0.1.0</h3>
      <ul>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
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
          ["WebView2", /Edg\/([\d.]+)/.exec(navigator.userAgent)?.[1] ?? "—"],
          [t("Account", "Аккаунт"), account],
          [t("Models", "Модели"), models],
          [t("Chats", "Чаты"), chats],
        ]),
    );
    return () => {
      current = false;
    };
  }, [explain, t]);
  if (!facts) return <Loading rows={5} />;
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

function Update() {
  const { t } = usePreferences();
  const [version, setVersion] = useState("");
  useEffect(() => {
    void api.version().then(setVersion, () => {});
  }, []);
  return (
    <p className="gx-dialog-text">
      {t(
        `Version ${version} is installed. Automatic updates are not connected yet, so the app cannot tell whether a newer version exists.`,
        `Установлена версия ${version}. Автообновление ещё не подключено, поэтому приложение не может узнать, есть ли версия новее.`,
      )}
    </p>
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
          {id === "update" && <Update />}
        </>
      )}
    </Dialog>
  );
}
