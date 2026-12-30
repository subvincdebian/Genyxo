import { useRef, useState, type CSSProperties, type FormEvent } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import type { Plugin } from "./contracts";
import { openExternal } from "./Markdown";
import { PluginLogo } from "./PluginLogo";
import { Crumbs, isInstalled, type usePluginActions } from "./plugin-tools";
import { usePreferences } from "./preferences-context";
import { Button, Icon, Menu, useFeedback } from "./ui";

type Actions = ReturnType<typeof usePluginActions>;

export function TokenForm({
  plugin,
  reload,
}: {
  plugin: Plugin;
  reload: () => Promise<void>;
}) {
  const { t, explain } = usePreferences();
  const [values, setValues] = useState<Readonly<Record<string, string>>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = plugin.token;
  if (!token) return null;
  const ready = token.fields.every(
    (field) => field.optional || values[field.key]?.trim(),
  );
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.connectPlugin(plugin.id, values);
      setValues({});
      await reload();
    } catch (failure) {
      setError(explain(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <form className="px-card px-token" onSubmit={(event) => void submit(event)}>
      <h2>
        {plugin.connected
          ? t("Replace the key", "Заменить ключ")
          : t("Connect with your key", "Подключить своим ключом")}
      </h2>
      {token.fields.map((field) => (
        <label key={field.key} className="gx-field">
          <span>{field.label}</span>
          <input
            className="gx-input"
            type={field.secret ? "password" : "text"}
            autoComplete="off"
            spellCheck={false}
            placeholder={field.placeholder}
            value={values[field.key] ?? ""}
            onChange={(event) =>
              setValues({ ...values, [field.key]: event.target.value })
            }
          />
        </label>
      ))}
      {error && (
        <p className="gx-field-error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <p>
          {token.help}{" "}
          {token.docsUrl && (
            <button type="button" onClick={() => openExternal(token.docsUrl)}>
              {t("Where to get it", "Где его взять")}
            </button>
          )}
        </p>
        <Button tone="primary" type="submit" busy={saving} disabled={!ready}>
          {plugin.connected
            ? t("Save", "Сохранить")
            : t("Connect", "Подключить")}
        </Button>
      </footer>
    </form>
  );
}

export function PluginPage({
  plugin,
  actions,
  reload,
}: {
  plugin: Plugin;
  actions: Actions;
  reload: () => Promise<void>;
}) {
  const { t } = usePreferences();
  const { navigate } = useWorkspace();
  const { notify, report } = useFeedback();
  const form = useRef<HTMLDivElement>(null);
  const installed = isInstalled(plugin);
  const busy = actions.busy === plugin.id;
  const unavailable = plugin.status === "unavailable";
  const soon = !installed && !plugin.configured;
  const status = plugin.needsAttention
    ? t("Access has expired", "Доступ истёк")
    : installed
      ? plugin.account
        ? t(`Connected as ${plugin.account}`, `Подключён как ${plugin.account}`)
        : t("Connected", "Подключён")
      : unavailable
        ? t("No public API", "Нет открытого API")
        : plugin.configured
          ? null
          : t("In development", "В разработке");
  const settings = () =>
    navigate({ page: "plugins", plugin: plugin.id, settings: true });
  const connect = () => {
    if (!plugin.token) return actions.connect(plugin);
    if (installed) return settings();
    form.current?.scrollIntoView({ block: "center" });
    form.current?.querySelector<HTMLElement>("input")?.focus();
  };
  return (
    <div
      className="px-detail"
      style={{ "--tint": plugin.tint || "#5ee0c4" } as CSSProperties}
    >
      <Crumbs />
      <header className="px-detail-head">
        <span className="px-tile is-hero">
          <PluginLogo id={plugin.id} />
        </span>
        <div>
          <h1>{plugin.name}</h1>
          <p>{plugin.description}</p>
          {status && (
            <span
              className="px-status"
              data-status={plugin.needsAttention ? "expired" : plugin.status}
            >
              {status}
            </span>
          )}
        </div>
        <Menu
          className="gx-icon-button"
          label={t("More actions", "Ещё действия")}
          trigger={<Icon name="more" />}
          items={[
            {
              label: t("Plugin settings", "Настройки плагина"),
              icon: "settings",
              onSelect: settings,
            },
            {
              label: t("Copy link", "Скопировать ссылку"),
              icon: "link",
              onSelect: () =>
                void navigator.clipboard
                  .writeText(`https://genyxo.com/plugins/${plugin.id}`)
                  .then(() => notify(t("Link copied", "Ссылка скопирована")))
                  .catch(report),
            },
            {
              label: t("Website", "Сайт сервиса"),
              icon: "external",
              disabled: !plugin.website,
              onSelect: () => openExternal(plugin.website),
            },
            ...(installed
              ? ([
                  {
                    label: t("Reconnect", "Переподключить"),
                    icon: "retry",
                    onSelect: connect,
                  },
                  "-",
                  {
                    label: t("Disconnect", "Отключить"),
                    icon: "trash",
                    danger: true,
                    onSelect: () => actions.disconnect(plugin),
                  },
                ] as const)
              : []),
          ]}
        />
        {installed && (
          <Button icon="settings" onClick={settings}>
            {t("Settings", "Настройки")}
          </Button>
        )}
        {installed && !plugin.needsAttention ? (
          <Button
            tone="primary"
            icon="compose"
            onClick={() => actions.tryNow(plugin)}
          >
            {t("Try in chat", "Попробовать в чате")}
          </Button>
        ) : (
          <Button
            tone="primary"
            icon={
              !plugin.configured
                ? unavailable
                  ? undefined
                  : "clock"
                : plugin.needsAttention
                  ? "retry"
                  : "plus"
            }
            busy={busy}
            disabled={!plugin.configured}
            onClick={connect}
          >
            {plugin.configured
              ? plugin.needsAttention
                ? t("Reconnect", "Переподключить")
                : t("Connect", "Подключить")
              : unavailable
                ? t("Unavailable", "Недоступен")
                : t("Soon", "Скоро")}
          </Button>
        )}
      </header>

      {plugin.prompts.length > 0 && (
        <div
          className="px-banner"
          data-soon={soon || undefined}
          role="group"
          aria-label={t("Example prompts", "Примеры запросов")}
        >
          {plugin.prompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="px-prompt"
              disabled={soon}
              onClick={() => actions.tryNow(plugin, prompt)}
            >
              <span>
                <b>
                  <PluginLogo id={plugin.id} />
                  {plugin.name}
                </b>{" "}
                {prompt}
              </span>
              {!soon && <Icon name="forward" />}
            </button>
          ))}
        </div>
      )}

      <p className="px-about">{plugin.about}</p>
      {soon && (
        <p className="px-notice is-soon" role="note">
          <Icon name="clock" />
          {unavailable && plugin.reason
            ? plugin.reason
            : t(
                "We are still working on this plugin. You will be able to connect it here as soon as it is ready.",
                "Мы ещё работаем над этим плагином. Как только он будет готов, его можно будет подключить здесь.",
              )}
        </p>
      )}
      {plugin.token && plugin.configured && !plugin.connected && (
        <div ref={form}>
          <TokenForm plugin={plugin} reload={reload} />
        </div>
      )}
      {(plugin.capabilities.length > 0 || plugin.permissions.length > 0) && (
        <div className="px-columns">
          <section>
            <h2>{t("What Genyxo can do", "Что умеет Genyxo")}</h2>
            <ul className="px-checks">
              {plugin.capabilities.map((item) => (
                <li key={item}>
                  <Icon name="check" />
                  {item}
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h2>{t("Access it asks for", "Какой доступ нужен")}</h2>
            <ul className="px-checks is-muted">
              {plugin.permissions.map((item) => (
                <li key={item}>
                  <Icon name="info" />
                  {item}
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
      {plugin.apps.length > 0 && (
        <section className="px-block">
          <h2>{t("Apps", "Приложения")}</h2>
          <ul className="px-card">
            {plugin.apps.map((app) => (
              <li key={app.name}>
                <span className="px-tile">
                  <PluginLogo id={plugin.id} />
                </span>
                <span className="px-copy">
                  <strong>
                    <span>{app.name}</span>
                  </strong>
                  <small>{app.description}</small>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <p className="px-safety">
        {t(
          "Anything that sends, publishes, pays or deletes waits for your confirmation in the chat.",
          "Всё, что отправляет, публикует, оплачивает или удаляет, ждёт вашего подтверждения в чате.",
        )}
      </p>
    </div>
  );
}
