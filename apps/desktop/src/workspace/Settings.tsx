import { useCallback, useEffect, useState, type ReactNode } from "react";
import { policyUrls, supportUrl } from "../native-workspace/product-help";
import {
  normalizeDisplayName,
  type Period,
} from "../native-workspace/account-data";
import { intervals } from "../native-workspace/wellbeing";
import { sendKeys, type Key, type SendKey } from "../p02/preferences";
import { api } from "./api";
import { useWorkspace, type SettingsTab } from "./app-context";
import { answerLanguages, type Preferences } from "./contracts";
import { openExternal } from "./Markdown";
import { usePreferences } from "./preferences-context";
import {
  Button,
  Dialog,
  Icon,
  IconButton,
  Loading,
  Segments,
  Switch,
  useFeedback,
} from "./ui";
import { useFocusSettings } from "./use-break-reminder";
import { useRemote } from "./use-remote";

function Setting({
  label,
  note,
  children,
}: {
  label: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <div className="gx-setting">
      <div>
        <span>{label}</span>
        {note && <small>{note}</small>}
      </div>
      {children}
    </div>
  );
}

function Select<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly Readonly<{ id: T; label: string }>[];
  onChange: (value: T) => void;
}) {
  return (
    <select
      className="gx-select"
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
    >
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function General() {
  const { t, lang, appearance, sendKey, change } = usePreferences();
  const [focus, saveFocus] = useFocusSettings();
  const set = (key: Key) => (value: string) =>
    change({ appearance: { ...appearance, [key]: value } });
  const themes = t("Theme", "Тема");
  const language = t("Language", "Язык");
  const size = t("Text size", "Размер текста");
  const width = t("Message width", "Ширина сообщений");
  const motion = t("Animations", "Анимации");
  const keys = t("Send with", "Отправка");
  const scroll = t("Follow the answer", "Следить за ответом");
  const rest = t("Break reminder", "Напоминание о перерыве");
  const shortcuts: Record<SendKey, string> = {
    enter: "Enter",
    "ctrl-enter": "Ctrl + Enter",
    "shift-enter": "Shift + Enter",
    "alt-enter": "Alt + Enter",
    off: t("Button only", "Только кнопкой"),
  };
  return (
    <>
      <Setting label={themes}>
        <Segments
          label={themes}
          value={appearance.theme}
          onChange={set("theme")}
          options={[
            { id: "system", label: t("System", "Системная") },
            { id: "light", label: t("Light", "Светлая") },
            { id: "dark", label: t("Dark", "Тёмная") },
          ]}
        />
      </Setting>
      <Setting label={language}>
        <Segments
          label={language}
          value={lang}
          onChange={(value) => change({ lang: value })}
          options={[
            { id: "ru", label: "Русский" },
            { id: "en", label: "English" },
          ]}
        />
      </Setting>
      <Setting label={size}>
        <Select
          label={size}
          value={appearance.zoom}
          onChange={set("zoom")}
          options={["90", "100", "110", "125", "150"].map((id) => ({
            id,
            label: `${id}%`,
          }))}
        />
      </Setting>
      <Setting label={width}>
        <Select
          label={width}
          value={appearance.width}
          onChange={set("width")}
          options={[
            { id: "narrow", label: t("Narrow", "Узкая") },
            { id: "standard", label: t("Standard", "Обычная") },
            { id: "wide", label: t("Wide", "Широкая") },
          ]}
        />
      </Setting>
      <Setting label={motion}>
        <Select
          label={motion}
          value={appearance.motion}
          onChange={set("motion")}
          options={[
            { id: "system", label: t("As in Windows", "Как в Windows") },
            { id: "full", label: t("On", "Включены") },
            { id: "reduced", label: t("Reduced", "Меньше движения") },
          ]}
        />
      </Setting>
      <Setting label={keys}>
        <Select
          label={keys}
          value={sendKey}
          onChange={(value) => change({ sendKey: value })}
          options={sendKeys.map((id) => ({ id, label: shortcuts[id] }))}
        />
      </Setting>
      <Setting
        label={scroll}
        note={t(
          "Scroll down while the answer is being written",
          "Прокручивать вниз, пока ответ пишется",
        )}
      >
        <Switch
          label={scroll}
          checked={appearance.scroll === "on"}
          onChange={(value) => set("scroll")(value ? "on" : "off")}
        />
      </Setting>
      <Setting label={rest}>
        <Select
          label={rest}
          value={String(focus.minutes)}
          onChange={(value) =>
            saveFocus({ ...focus, minutes: Number(value) })
          }
          options={intervals.map((minutes) => ({
            id: String(minutes),
            label: minutes
              ? t(`Every ${minutes} min`, `Каждые ${minutes} мин`)
              : t("Off", "Выключено"),
          }))}
        />
      </Setting>
    </>
  );
}

function Instructions({
  preferences,
  onSave,
}: {
  preferences: Preferences;
  onSave: (patch: Partial<Preferences>) => Promise<void>;
}) {
  const { t } = usePreferences();
  const [value, setValue] = useState(preferences.customInstructions);
  const [saving, setSaving] = useState(false);
  const dirty = value.trim() !== preferences.customInstructions.trim();
  return (
    <form
      className="gx-field"
      onSubmit={(event) => {
        event.preventDefault();
        setSaving(true);
        void onSave({ customInstructions: value.trim() }).finally(() =>
          setSaving(false),
        );
      }}
    >
      <label htmlFor="gx-instructions">
        {t("Instructions for Genyxo", "Инструкции для Genyxo")}
      </label>
      <textarea
        id="gx-instructions"
        className="gx-input"
        rows={5}
        maxLength={4_000}
        value={value}
        placeholder={t(
          "Answer briefly, show code in TypeScript",
          "Отвечай коротко, код показывай на TypeScript",
        )}
        onChange={(event) => setValue(event.target.value)}
      />
      {dirty && (
        <div className="gx-field-actions">
          <Button onClick={() => setValue(preferences.customInstructions)}>
            {t("Reset", "Вернуть")}
          </Button>
          <Button tone="primary" type="submit" busy={saving}>
            {t("Save", "Сохранить")}
          </Button>
        </div>
      )}
    </form>
  );
}

function Personalization() {
  const { t, explain } = usePreferences();
  const { notify } = useFeedback();
  const preferences = useRemote(api.preferences);
  const memories = useRemote(api.memories);
  const [fact, setFact] = useState("");
  const failed = (error: unknown) =>
    notify(explain(error), { tone: "error" });
  const save = async (patch: Partial<Preferences>) => {
    const before = preferences.data;
    preferences.change((current) => ({ ...current, ...patch }));
    try {
      const saved = await api.savePreferences(patch);
      preferences.change(() => saved);
    } catch (error) {
      if (before) preferences.change(() => before);
      failed(error);
    }
  };
  if (!preferences.data)
    return preferences.error === null ? (
      <Loading rows={4} shape="form" />
    ) : (
      <div className="gx-error" role="alert">
        <p>{explain(preferences.error)}</p>
        <Button onClick={() => void preferences.reload()}>
          {t("Try again", "Повторить")}
        </Button>
      </div>
    );
  const { data } = preferences;
  const answers = t("Answer language", "Язык ответов");
  const memory = t("Memory", "Память");
  const languages: Record<(typeof answerLanguages)[number], string> = {
    auto: t("As in the question", "Как в вопросе"),
    en: "English",
    uk: "Українська",
    es: "Español",
    de: "Deutsch",
    fr: "Français",
  };
  return (
    <>
      <Instructions
        key={data.customInstructions}
        preferences={data}
        onSave={save}
      />
      <Setting label={answers}>
        <Select
          label={answers}
          value={data.responseLanguage}
          onChange={(responseLanguage) => void save({ responseLanguage })}
          options={answerLanguages.map((id) => ({ id, label: languages[id] }))}
        />
      </Setting>
      <Setting
        label={memory}
        note={t(
          "Genyxo keeps facts from chats and uses them in new answers",
          "Genyxo запоминает факты из чатов и учитывает их в новых ответах",
        )}
      >
        <Switch
          label={memory}
          checked={data.memory}
          onChange={(value) => void save({ memory: value })}
        />
      </Setting>
      {data.memory && (
        <>
          <form
            className="gx-inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              const content = fact.trim();
              if (!content) return;
              setFact("");
              void api.saveMemory(content).then(
                (item) =>
                  memories.change((page) => ({
                    ...page,
                    items: [
                      item,
                      ...page.items.filter((row) => row.id !== item.id),
                    ],
                  })),
                (error: unknown) => {
                  setFact(content);
                  failed(error);
                },
              );
            }}
          >
            <input
              className="gx-input"
              value={fact}
              maxLength={500}
              placeholder={t("Remember a fact", "Запомнить факт")}
              aria-label={t("Remember a fact", "Запомнить факт")}
              onChange={(event) => setFact(event.target.value)}
            />
            <Button type="submit" disabled={!fact.trim()}>
              {t("Add", "Добавить")}
            </Button>
          </form>
          {memories.data && memories.data.items.length > 0 && (
            <ul className="gx-memories">
              {memories.data.items.map((item) => (
                <li key={item.id}>
                  <span>{item.content}</span>
                  <IconButton
                    icon="trash"
                    label={t("Forget", "Забыть")}
                    onClick={() => {
                      memories.change((page) => ({
                        ...page,
                        items: page.items.filter((row) => row.id !== item.id),
                      }));
                      void api.deleteMemory(item.id).catch((error: unknown) => {
                        failed(error);
                        void memories.reload();
                      });
                    }}
                  />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function AccountName() {
  const { t, explain } = usePreferences();
  const { notify } = useFeedback();
  const { profile, refreshProfile } = useWorkspace();
  const [value, setValue] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const name = profile?.name ?? "";
  const label = t("Name", "Имя");
  const next = value === null ? null : normalizeDisplayName(value);
  async function save() {
    if (!next) return;
    setSaving(true);
    try {
      const access = await api.nameState();
      if (access?.state !== "editable") {
        openExternal("https://genyxo.com/profile");
        return;
      }
      const result = await api.saveName(next, access.data.expectedName);
      if (result?.state === "confirmed") {
        await refreshProfile();
        setValue(null);
      } else
        notify(
          t(
            "The name was not saved. Try again.",
            "Имя не сохранилось. Повторите.",
          ),
          { tone: "error" },
        );
    } catch (error) {
      notify(explain(error), { tone: "error" });
    } finally {
      setSaving(false);
    }
  }
  return (
    <Setting label={label}>
      {value === null ? (
        <span className="gx-value">
          {name || t("Not set", "Не указано")}
          <IconButton
            icon="pencil"
            label={t("Edit name", "Изменить имя")}
            disabled={!profile}
            onClick={() => setValue(name)}
          />
        </span>
      ) : (
        <form
          className="gx-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <input
            className="gx-input"
            ref={(element) => element?.focus()}
            value={value}
            maxLength={50}
            aria-label={label}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              setValue(null);
            }}
          />
          <Button type="submit" busy={saving} disabled={!next || next === name}>
            {t("Save", "Сохранить")}
          </Button>
        </form>
      )}
    </Setting>
  );
}

function AccountTab() {
  const { t, explain } = usePreferences();
  const { profile, signOut } = useWorkspace();
  const { notify } = useFeedback();
  const [leaving, setLeaving] = useState(false);
  return (
    <>
      <AccountName />
      <Setting label={t("Email", "Почта")}>
        <span className="gx-value">{profile?.email ?? "—"}</span>
      </Setting>
      <Setting
        label={t("Plan and payment", "Тариф и оплата")}
        note={t("Managed on the site", "Управление на сайте")}
      >
        <Button
          icon="external"
          onClick={() => openExternal("https://genyxo.com/profile")}
        >
          {t("Open", "Открыть")}
        </Button>
      </Setting>
      <Setting
        label={t("Sign out on this device", "Выйти на этом устройстве")}
        note={t(
          "Chats stay in your Genyxo account",
          "Чаты останутся в аккаунте Genyxo",
        )}
      >
        <Button
          busy={leaving}
          onClick={() => {
            setLeaving(true);
            void signOut().catch((error: unknown) => {
              setLeaving(false);
              notify(explain(error), { tone: "error" });
            });
          }}
        >
          {t("Sign out", "Выйти")}
        </Button>
      </Setting>
    </>
  );
}

function UsageTab() {
  const { t, locale, explain } = usePreferences();
  const [period, setPeriod] = useState<Period>(30);
  const load = useCallback(() => api.usage(period), [period]);
  const { data, error, loading, reload } = useRemote(load);
  const number = (value: number) =>
    value.toLocaleString(locale, { maximumFractionDigits: 1 });
  const peak = Math.max(1, ...(data?.days.map((day) => day.credits) ?? []));
  const label = t("Period", "Период");
  return (
    <>
      <Segments
        label={label}
        value={String(period)}
        onChange={(value) => setPeriod(Number(value) as Period)}
        options={["7", "30", "90"].map((id) => ({
          id,
          label: t(`${id} days`, `${id} дней`),
        }))}
      />
      {loading && !data && <Loading rows={5} shape="facts" />}
      {error !== null && (
        <div className="gx-error" role="alert">
          <p>{explain(error)}</p>
          <Button onClick={() => void reload()}>
            {t("Try again", "Повторить")}
          </Button>
        </div>
      )}
      {error === null && data && (
        <div aria-busy={loading}>
          <dl className="gx-stats">
            <div>
              <dt>{t("Credits left", "Осталось кредитов")}</dt>
              <dd>{number(data.creditsBalance)}</dd>
            </div>
            <div>
              <dt>{t("Spent", "Потрачено")}</dt>
              <dd>{number(data.totalCredits)}</dd>
            </div>
            <div>
              <dt>{t("Requests", "Запросов")}</dt>
              <dd>{number(data.requests)}</dd>
            </div>
          </dl>
          {data.totalCredits > 0 && (
            <div
              className="gx-bars"
              role="img"
              aria-label={t(
                `Credits by day, ${number(data.totalCredits)} in total`,
                `Кредиты по дням, всего ${number(data.totalCredits)}`,
              )}
            >
              {data.days.map((day) => (
                <span
                  key={day.date}
                  title={`${new Date(`${day.date}T00:00:00Z`).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" })}: ${number(day.credits)}`}
                >
                  <i
                    data-empty={day.credits === 0 || undefined}
                    style={{
                      height: `${Math.max(2, (day.credits / peak) * 100)}%`,
                    }}
                  />
                </span>
              ))}
            </div>
          )}
          {data.models.length > 0 && (
            <table className="gx-usage-table">
              <thead>
                <tr>
                  <th>{t("Model", "Модель")}</th>
                  <th>{t("Requests", "Запросы")}</th>
                  <th>{t("Credits", "Кредиты")}</th>
                </tr>
              </thead>
              <tbody>
                {data.models.map((row) => (
                  <tr key={row.name}>
                    <td>{row.name}</td>
                    <td>{number(row.requests)}</td>
                    <td>{number(row.credits)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </>
  );
}

function About() {
  const { t } = usePreferences();
  const [version, setVersion] = useState("");
  useEffect(() => {
    void api.version().then(setVersion, () => {});
  }, []);
  const links = [
    [t("Support", "Поддержка"), supportUrl],
    [t("Terms of service", "Условия использования"), policyUrls.terms],
    [t("Privacy policy", "Конфиденциальность"), policyUrls.privacy],
  ] as const;
  return (
    <>
      <Setting label={t("Version", "Версия")}>
        <span className="gx-value">{version}</span>
      </Setting>
      {links.map(([label, url]) => (
        <button
          key={url}
          type="button"
          className="gx-setting is-link"
          onClick={() => openExternal(url)}
        >
          <span>{label}</span>
          <Icon name="external" />
        </button>
      ))}
    </>
  );
}

export function SettingsDialog({ tab }: { tab: SettingsTab }) {
  const { t } = usePreferences();
  const { openSettings } = useWorkspace();
  const tabs: readonly Readonly<{ id: SettingsTab; label: string }>[] = [
    { id: "general", label: t("General", "Общие") },
    { id: "personalization", label: t("Personalization", "Персонализация") },
    { id: "account", label: t("Account", "Аккаунт") },
    { id: "usage", label: t("Usage", "Использование") },
    { id: "about", label: t("About", "О приложении") },
  ];
  return (
    <Dialog
      title={t("Settings", "Настройки")}
      className="is-settings"
      onClose={() => openSettings(null)}
    >
      {() => (
        <div className="gx-settings">
          <div className="gx-settings-tabs" role="tablist" aria-orientation="vertical">
            {tabs.map((item, index) => (
              <button
                key={item.id}
                id={`gx-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={item.id === tab}
                aria-controls="gx-settings-panel"
                tabIndex={item.id === tab ? 0 : -1}
                onClick={() => openSettings(item.id)}
                onKeyDown={(event) => {
                  const step =
                    event.key === "ArrowDown" || event.key === "ArrowRight"
                      ? 1
                      : event.key === "ArrowUp" || event.key === "ArrowLeft"
                        ? -1
                        : 0;
                  if (!step) return;
                  event.preventDefault();
                  const next =
                    tabs[(index + step + tabs.length) % tabs.length].id;
                  openSettings(next);
                  document.getElementById(`gx-tab-${next}`)?.focus();
                }}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div
            key={tab}
            id="gx-settings-panel"
            className="gx-settings-panel"
            role="tabpanel"
            aria-labelledby={`gx-tab-${tab}`}
          >
            {tab === "general" && <General />}
            {tab === "personalization" && <Personalization />}
            {tab === "account" && <AccountTab />}
            {tab === "usage" && <UsageTab />}
            {tab === "about" && <About />}
          </div>
        </div>
      )}
    </Dialog>
  );
}
