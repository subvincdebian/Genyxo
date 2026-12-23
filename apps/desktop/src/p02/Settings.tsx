import { useEffect, useState, type Dispatch } from "react";
import { catalog } from "./catalog";
import {
  choices,
  defaults,
  present,
  sendKeys,
  type SendKey,
  type Appearance,
  type Key,
  type Lang,
  type Text,
} from "./preferences";
import { Modal } from "./controls";
import { Performance } from "./Manager";
import type { QueueAction, QueueState } from "../queue/workspace";
import type { DesktopVersion } from "../contract";
export const sections = [
  ["Account", "Аккаунт"],
  ["Billing", "Оплата"],
  ["Usage", "Использование"],
  ["Appearance", "Оформление"],
  ["Your Genyxo", "Ваш Genyxo"],
  ["Capabilities", "Возможности"],
  ["Notifications", "Уведомления"],
  ["Privacy", "Приватность"],
  ["Wellbeing", "Благополучие"],
  ["Plugins", "Плагины"],
  ["Code", "Code"],
  ["Desktop app", "Приложение"],
  ["Performance", "Производительность"],
] as const;
const appearanceLabels: Record<Key, string> = {
  popups: "Popups",
  dynamic: "Dynamic conversations",
  scroll: "Scroll to bottom on send",
  single: "Single-key shortcuts",
  theme: "Theme",
  font: "Interface font",
  response: "Response font",
  width: "Transcript width",
  zoom: "Zoom",
  motion: "Motion",
  contrast: "Contrast",
  codeFont: "Code font",
  codeSize: "Code font size",
  darkCode: "Dark code theme",
  lightCode: "Light code theme",
};
const localized: Record<string, string> = {
  auto: "Автоматически скрывать",
  keep: "Оставлять на экране",
  on: "Включено",
  off: "Выключено",
  dark: "Тёмная",
  light: "Светлая",
  system: "Системный",
  inter: "Inter",
  serif: "С засечками",
  inherit: "Как интерфейс",
  mono: "Моноширинный",
  standard: "Стандартный",
  narrow: "Узкая",
  wide: "Широкая",
  reduced: "Сокращённая",
  full: "Полная",
  high: "Высокий",
  monospace: "Моноширинный",
};
export function Settings({
  outline,
  accountPanel,
  officialAccount,
  start,
  t,
  lang,
  setLang,
  sendKey,
  setSendKey,
  appearance,
  save,
  close,
  info,
  menuError,
  queue,
  dispatch,
}: {
  outline: string[];
  accountPanel?: import("react").ReactNode;
  officialAccount?: import("react").ReactNode;
  start: string;
  t: Text;
  lang: Lang;
  setLang: (l: Lang) => void;
  sendKey: SendKey;
  setSendKey: (k: SendKey) => void;
  appearance: Appearance;
  save: (a: Appearance) => void;
  close: () => void;
  info: DesktopVersion | null | undefined;
  menuError: boolean;
  queue: QueueState;
  dispatch: Dispatch<QueueAction>;
}) {
  const [section, select] = useState(start),
    [query, search] = useState(""),
    [detail, setDetail] = useState(""),
    [draft, setDraft] = useState(appearance);
  useEffect(() => {
    present(draft);
    return () => present(appearance);
  }, [draft, appearance]);
  const rows = catalog.filter((x) =>
    query.trim()
      ? x
          .slice(0)
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()) ||
        (sections.find((s) => s[0] === x[1])?.[1] ?? "")
          .toLowerCase()
          .includes(query.trim().toLowerCase())
      : x[1] === section,
  );
  const neutral = t(
    "Not connected. No account, device or server setting is changed.",
    "Не подключено. Настройки аккаунта, устройства и сервера не меняются.",
  );
  const closeLabel = t("Close", "Закрыть");
  const changed = Object.keys(draft).some(
    (k) => draft[k as Key] !== appearance[k as Key],
  );
  const appName = sections.find((s) => s[0] === section)!;
  function rowList() {
    return rows.map(([id, sec, en, ru]) => (
      <button
        className="catalogrow"
        key={id}
        onClick={() => {
          if (
            query.trim() &&
            ["Appearance", "Performance", "Desktop app"].includes(sec)
          ) {
            search("");
            select(sec);
          } else setDetail(t(en, ru));
        }}
      >
        <span>{t(en, ru)}</span>
        <small>{id}</small>
      </button>
    ));
  }
  return (
    <Modal
      title={t("Settings", "Настройки")}
      large
      close={close}
      closeLabel={closeLabel}
    >
      <div className="settingsgrid">
        <div className="settingsnav">
          <input
            type="search"
            aria-label={t("Search all settings", "Поиск во всех настройках")}
            placeholder={t("Search settings…", "Искать настройки…")}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div
            role="tablist"
            aria-label={t("Setting categories", "Разделы настроек")}
            aria-orientation="vertical"
          >
            {sections.map(([en, ru], i) => (
              <button
                id={"tab-" + i}
                role="tab"
                key={en}
                aria-selected={!query && section === en}
                aria-controls="settings-page"
                tabIndex={section === en ? 0 : -1}
                onClick={() => {
                  search("");
                  select(en);
                }}
                onKeyDown={(e) => {
                  const n = sections.length;
                  const next =
                    e.key === "ArrowDown"
                      ? (i + 1) % n
                      : e.key === "ArrowUp"
                        ? (i + n - 1) % n
                        : e.key === "Home"
                          ? 0
                          : e.key === "End"
                            ? n - 1
                            : -1;
                  if (next >= 0) {
                    e.preventDefault();
                    search("");
                    select(sections[next][0]);
                    document.getElementById("tab-" + next)?.focus();
                  }
                }}
              >
                {t(en, ru)}
              </button>
            ))}
          </div>
        </div>
        <section
          id="settings-page"
          className="settingspage"
          role={query ? "region" : "tabpanel"}
          aria-label={
            query
              ? t("Search results", "Результаты поиска")
              : t(appName[0], appName[1])
          }
        >
          <h3>
            {query
              ? t("Search results", "Результаты поиска")
              : t(appName[0], appName[1])}
          </h3>
          {query ? (
            rows.length ? (
              rowList()
            ) : (
              <p role="status">
                {t(
                  "No settings found. Try another word.",
                  "Настройки не найдены. Попробуйте другое слово.",
                )}
              </p>
            )
          ) : section === "Appearance" ? (
            <>
              {Object.entries(appearanceLabels).map(([key, en]) => {
                const k = key as Key;
                const row = catalog.find(
                  (x) => x[1] === "Appearance" && x[2] === en,
                )!;
                return (
                  <label key={k} className="setting">
                    {t(row[2], row[3])}
                    <select
                      value={draft[k]}
                      onChange={(e) =>
                        setDraft({ ...draft, [k]: e.target.value })
                      }
                    >
                      {choices[k].map((x) => (
                        <option key={x} value={x}>
                          {k === "zoom"
                            ? x + "%"
                            : k === "codeSize"
                              ? x + " px"
                              : t(x, localized[x] ?? x)}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
              <div className="preview">
                <strong>{t("Live preview", "Предпросмотр")}</strong>
                <p className="response">
                  {t("A reply appears here.", "Здесь появится ответ.")}
                </p>
                <code>const ready = true;</code>
              </div>
              <div className="chips">
                <button disabled={!changed} onClick={() => save(draft)}>
                  {t("Apply", "Применить")}
                </button>
                <button
                  disabled={!changed}
                  onClick={() => setDraft(appearance)}
                >
                  {t("Undo changes", "Отменить изменения")}
                </button>
                <button onClick={() => setDraft({ ...defaults })}>
                  {t("Defaults", "По умолчанию")}
                </button>
              </div>
              {rows
                .filter((x) => !Object.values(appearanceLabels).includes(x[2]))
                .map((x) => (
                  <button
                    className="catalogrow"
                    key={x[0]}
                    onClick={() => setDetail(t(x[2], x[3]))}
                  >
                    {t(x[2], x[3])}
                    <small>{x[0]}</small>
                  </button>
                ))}
            </>
          ) : section === "Performance" ? (
            <Performance t={t} queue={queue} dispatch={dispatch} />
          ) : section === "Desktop app" ? (
            <>
              <label className="setting">
                {t("Language", "Язык")}
                <select
                  value={lang}
                  onChange={(e) => setLang(e.target.value as Lang)}
                >
                  <option value="ru">Русский</option>
                  <option value="en">English</option>
                </select>
              </label>
              <label className="setting">
                {t("Send key combination", "Клавиши отправки")}
                <select
                  value={sendKey}
                  onChange={(e) => setSendKey(e.currentTarget.value as SendKey)}
                >
                  {sendKeys.map((key, i) => (
                    <option key={key} value={key}>
                      {
                        [
                          "Enter",
                          info?.platform === "macos" ? "⌘+Enter" : "Ctrl+Enter",
                          "Shift+Enter",
                          "Alt+Enter",
                          t(
                            "Keyboard sending off",
                            "Без отправки с клавиатуры",
                          ),
                        ][i]
                      }
                    </option>
                  ))}
                </select>
              </label>
              <p className="muted">
                {t(
                  "This shortcut applies only on this desktop.",
                  "Сочетание действует только в настольном приложении.",
                )}
              </p>
              <dl>
                {[
                  [t("Desktop version", "Версия приложения"), info?.version],
                  [t("Release channel", "Канал сборки"), info?.channel],
                  [t("Platform", "Платформа"), info?.platform],
                  [
                    t("Window storage", "Хранилище окна"),
                    info?.storage === "ready" ? "SQLite" : undefined,
                  ],
                ].map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v ?? t("Unavailable", "Недоступно")}</dd>
                  </div>
                ))}
              </dl>
              <p className="muted" role="status">
                {info === undefined
                  ? t("Reading version…", "Проверяем версию…")
                  : !info
                    ? t(
                        "Native bridge unavailable.",
                        "Нет связи с настольным приложением.",
                      )
                    : t(
                        "Local desktop information.",
                        "Локальные данные приложения.",
                      )}{" "}
                {menuError
                  ? t(
                      "Use the window buttons instead of the native menu.",
                      "Используйте кнопки окна вместо системного меню.",
                    )
                  : ""}
              </p>
              {rows
                .filter(
                  (x) => !["Desktop version", "Release channel"].includes(x[2]),
                )
                .map((x) => (
                  <button
                    key={x[0]}
                    className="catalogrow"
                    onClick={() => setDetail(t(x[2], x[3]))}
                  >
                    {t(x[2], x[3])}
                    <small>{x[0]}</small>
                  </button>
                ))}
            </>
          ) : (
            <>
              {section === "Account" && accountPanel}
              {officialAccount &&
                [
                  "Billing",
                  "Usage",
                  "Your Genyxo",
                  "Notifications",
                  "Privacy",
                ].includes(section) && (
                  <div className="preview">
                    <p className="muted">
                      {t(
                        "This desktop does not change cloud settings. Use official Account settings in your browser.",
                        "Это приложение не меняет облачные настройки. Откройте официальный аккаунт в браузере.",
                      )}
                    </p>
                    <div className="chips">{officialAccount}</div>
                  </div>
                )}
              <p className="muted">{neutral}</p>
              {rowList()}
            </>
          )}
        </section>
      </div>
      {detail && (
        <Modal
          title={detail}
          close={() => setDetail("")}
          closeLabel={closeLabel}
        >
          {detail === t("Conversation outline", "Оглавление беседы") ? (
            outline.length ? (
              <ol>
                {outline.map((v, i) => (
                  <li key={i}>{v.slice(0, 100)}</li>
                ))}
              </ol>
            ) : (
              <p>
                {t(
                  "No messages in this session.",
                  "В этом сеансе нет сообщений.",
                )}
              </p>
            )
          ) : (
            <p>{neutral}</p>
          )}
          <button data-initial onClick={() => setDetail("")}>
            {closeLabel}
          </button>
        </Modal>
      )}
    </Modal>
  );
}
