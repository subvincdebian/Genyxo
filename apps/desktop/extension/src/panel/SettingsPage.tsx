import { useEffect, useState, type FormEvent } from "react";
import { languages } from "../../../src/workspace/languages";
import { usePreferences } from "../../../src/workspace/preferences-context";
import { Section, Setting } from "../../../src/workspace/settings/parts";
import {
  Button,
  Choice,
  Icon,
  IconButton,
  Switch,
} from "../../../src/workspace/ui";
import { siteOf } from "../settings";
import { siteIcon } from "./Composer";
import { changeSettings, openTab, useSettings } from "./desk";

const asTab = location.search === "?settings";

export function SettingsPage() {
  const { t } = usePreferences();
  return (
    <main className="gp-tab">
      <h1>{t("Genyxo in the browser", "Genyxo в браузере")}</h1>
      <SettingsView />
    </main>
  );
}

export function SettingsView() {
  const { t, lang, appearance, change } = usePreferences();
  const { mode, everyTab, keepFocus, notify, closed, allowed } = useSettings();
  return (
    <div className="gp-settings is-settings">
      <Section title={t("Work in tabs", "Работа во вкладках")}>
        <Setting
          label={t("Mode", "Режим")}
          note={t(
            "Sending, paying, deleting and publishing always wait for you.",
            "Отправка, оплата, удаление и публикация всегда ждут вас.",
          )}
        >
          <Choice
            label={t("Mode", "Режим")}
            value={mode}
            options={[
              { id: "ask", label: t("Ask", "Спрашивать") },
              { id: "auto", label: t("Auto", "Авто") },
            ]}
            onChange={(next) => changeSettings({ mode: next })}
          />
        </Setting>
        <Toggle
          label={t("Access to all tabs", "Доступ ко всем вкладкам")}
          note={t(
            "Otherwise only the tabs of the Genyxo group.",
            "Иначе только вкладки группы Genyxo.",
          )}
          checked={everyTab}
          onChange={(on) => changeSettings({ everyTab: on })}
        />
        <Toggle
          label={t("Keep me on my tab", "Не переключать мою вкладку")}
          note={t(
            "Genyxo opens its tabs in the background.",
            "Genyxo открывает свои вкладки в фоне.",
          )}
          checked={keepFocus}
          onChange={(on) => changeSettings({ keepFocus: on })}
        />
        <Toggle
          label={t("Notifications", "Уведомления")}
          note={t(
            "When a reply is ready or a decision is needed.",
            "Когда ответ готов или нужно ваше решение.",
          )}
          checked={notify}
          onChange={(on) => changeSettings({ notify: on })}
        />
      </Section>
      <Sites
        title={t("Closed sites", "Закрытые сайты")}
        note={t(
          "Genyxo never reads or touches them. Banks and password managers are closed already.",
          "Genyxo их не читает и не трогает. Банки и менеджеры паролей уже закрыты.",
        )}
        list={closed}
        onChange={(next) => changeSettings({ closed: next })}
      />
      <Sites
        title={t("Allowed without asking", "Разрешены без вопроса")}
        note={t(
          "In the “Ask” mode Genyxo acts here at once.",
          "В режиме «Спрашивать» Genyxo действует здесь сразу.",
        )}
        list={allowed}
        onChange={(next) => changeSettings({ allowed: next })}
      />
      <Section title={t("Panel", "Панель")}>
        <Microphone />
        <Shortcuts />
        <Setting label={t("Language", "Язык")}>
          <Choice
            label={t("Language", "Язык")}
            value={lang}
            options={languages}
            onChange={(next) => change({ lang: next })}
          />
        </Setting>
        <Setting label={t("Theme", "Тема")}>
          <Choice
            label={t("Theme", "Тема")}
            value={appearance.theme}
            options={[
              { id: "system", label: t("System", "Как в системе") },
              { id: "light", label: t("Light", "Светлая") },
              { id: "dark", label: t("Dark", "Тёмная") },
            ]}
            onChange={(theme) => change({ appearance: { ...appearance, theme } })}
          />
        </Setting>
      </Section>
    </div>
  );
}

function Toggle({
  label,
  note,
  checked,
  onChange,
}: {
  label: string;
  note: string;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <Setting label={label} note={note}>
      <Switch label={label} checked={checked} onChange={onChange} />
    </Setting>
  );
}

function Sites({
  title,
  note,
  list,
  onChange,
}: {
  title: string;
  note: string;
  list: readonly string[];
  onChange: (list: readonly string[]) => void;
}) {
  const { t } = usePreferences();
  const [address, setAddress] = useState("");
  const [wrong, setWrong] = useState(false);
  function add(event: FormEvent) {
    event.preventDefault();
    const site = siteOf(address);
    setWrong(!site);
    if (!site) return;
    if (!list.includes(site)) onChange([...list, site].sort());
    setAddress("");
  }
  const label = t("Site address", "Адрес сайта");
  return (
    <Section title={title} note={note}>
      {list.map((site) => (
        <div key={site} className="gp-site">
          <img src={siteIcon(`https://${site}`)} alt="" />
          <span>{site}</span>
          <IconButton
            icon="close"
            label={t(`Remove ${site}`, `Убрать ${site}`)}
            onClick={() => onChange(list.filter((item) => item !== site))}
          />
        </div>
      ))}
      <form className="gp-add" onSubmit={add}>
        <input
          className="gx-input"
          value={address}
          placeholder="example.com"
          aria-label={`${title}: ${label}`}
          aria-invalid={wrong}
          onChange={(event) => {
            setAddress(event.target.value);
            setWrong(false);
          }}
        />
        <Button type="submit" disabled={!address.trim()}>
          {t("Add", "Добавить")}
        </Button>
      </form>
      {wrong && (
        <p className="gx-field-error" role="alert">
          {t("Enter an address like example.com", "Введите адрес вида example.com")}
        </p>
      )}
    </Section>
  );
}

function Microphone() {
  const { t } = usePreferences();
  const [state, setState] = useState<PermissionState>("prompt");
  useEffect(() => {
    let status: PermissionStatus | null = null;
    const sync = () => status && setState(status.state);
    void navigator.permissions
      .query({ name: "microphone" as PermissionName })
      .then((found) => {
        status = found;
        found.addEventListener("change", sync);
        sync();
      })
      .catch(() => undefined);
    return () => status?.removeEventListener("change", sync);
  }, []);
  async function allow() {
    if (!asTab) return openTab("panel.html?settings");
    const stream = await navigator.mediaDevices
      .getUserMedia({ audio: true })
      .catch(() => null);
    stream?.getTracks().forEach((track) => track.stop());
  }
  return (
    <Setting
      label={t("Microphone", "Микрофон")}
      note={
        state === "denied"
          ? t(
              "Turned off in the browser. Click the icon to the left of the address to allow it.",
              "Выключен в браузере. Разрешите его через значок слева от адреса.",
            )
          : t("For dictation.", "Для диктовки.")
      }
    >
      {state === "granted" ? (
        <span className="gx-value">
          <Icon name="check" />
          {t("Allowed", "Разрешён")}
        </span>
      ) : (
        <Button
          disabled={asTab && state === "denied"}
          onClick={() => void allow()}
        >
          {t("Allow", "Разрешить")}
        </Button>
      )}
    </Setting>
  );
}

function Shortcuts() {
  const { t } = usePreferences();
  const [keys, setKeys] = useState<readonly chrome.commands.Command[]>([]);
  useEffect(() => {
    const load = () => void chrome.commands.getAll().then(setKeys);
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);
  const of = (name: string) =>
    keys.find((item) => item.name === name)?.shortcut || "—";
  const rows = [
    `${t("Panel", "Панель")} ${of("_execute_action")}`,
    `${t("New chat", "Новый чат")} ${of("new-chat")}`,
    `${t("Dictate", "Диктовать")} ${of("dictate")}`,
  ];
  return (
    <Setting label={t("Shortcuts", "Клавиши")} note={rows.join(" · ")}>
      <Button
        onClick={() =>
          void chrome.tabs.create({ url: "chrome://extensions/shortcuts" })
        }
      >
        {t("Change", "Изменить")}
      </Button>
    </Setting>
  );
}
