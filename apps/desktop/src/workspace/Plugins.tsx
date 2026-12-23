import { useEffect, useState } from "react";
import { api } from "./api";
import type { Plugin } from "./contracts";
import { openExternal } from "./Markdown";
import { usePreferences } from "./preferences-context";
import {
  Button,
  Dialog,
  Empty,
  Icon,
  Loading,
  Page,
  SearchField,
  Segments,
  useFeedback,
} from "./ui";
import { useRemote } from "./use-remote";

const Badge = ({ plugin }: { plugin: Plugin }) => (
  <span
    className="gx-plugin-badge"
    style={plugin.tint ? { color: `color-mix(in oklab, ${plugin.tint} 50%, var(--ink))` } : undefined}
    aria-hidden="true"
  >
    {plugin.name.slice(0, 1)}
  </span>
);

function Details({
  plugin,
  onClose,
  onChanged,
}: {
  plugin: Plugin;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const { t, explain } = usePreferences();
  const { notify, confirm } = useFeedback();
  const [busy, setBusy] = useState(false);
  const act = (work: Promise<unknown>) => {
    setBusy(true);
    void work
      .then(onChanged)
      .catch((error: unknown) => notify(explain(error), { tone: "error" }))
      .finally(() => setBusy(false));
  };
  return (
    <Dialog title={plugin.name} onClose={onClose}>
      {(close) => (
        <>
          <p className="gx-dialog-text">{plugin.about || plugin.description}</p>
          {plugin.capabilities.length > 0 && (
            <>
              <h3 className="gx-subtitle">{t("Can do", "Умеет")}</h3>
              <ul className="gx-bullets">
                {plugin.capabilities.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </>
          )}
          {plugin.permissions.length > 0 && (
            <>
              <h3 className="gx-subtitle">{t("Access", "Доступ")}</h3>
              <ul className="gx-bullets">
                {plugin.permissions.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </>
          )}
          {plugin.connected && (
            <p className="gx-note">
              {plugin.needsAttention
                ? t("Reconnect on the site.", "Подключите заново на сайте.")
                : plugin.account
                  ? t(
                      `Connected as ${plugin.account}`,
                      `Подключён как ${plugin.account}`,
                    )
                  : t("Connected", "Подключён")}
            </p>
          )}
          {!plugin.connected && !plugin.open && plugin.configured && (
            <p className="gx-note">
              {t(
                "The account is connected on the Genyxo site. Come back here afterwards.",
                "Аккаунт подключается на сайте Genyxo. После этого вернитесь сюда.",
              )}
            </p>
          )}
          <footer className="gx-dialog-actions">
            {plugin.connected ? (
              <Button
                tone="danger"
                busy={busy}
                onClick={() =>
                  confirm({
                    title: t("Disconnect plugin?", "Отключить плагин?"),
                    text: t(
                      `Genyxo will lose access to ${plugin.name}.`,
                      `Genyxo потеряет доступ к ${plugin.name}.`,
                    ),
                    action: t("Disconnect", "Отключить"),
                    onConfirm: () => act(api.disconnectPlugin(plugin.id)),
                  })
                }
              >
                {t("Disconnect", "Отключить")}
              </Button>
            ) : (
              <Button onClick={close}>{t("Close", "Закрыть")}</Button>
            )}
            {!plugin.configured ? (
              <Button disabled>{t("Unavailable", "Недоступен")}</Button>
            ) : plugin.open && !plugin.connected ? (
              <Button
                tone="primary"
                busy={busy}
                onClick={() => act(api.enablePlugin(plugin.id))}
              >
                {t("Turn on", "Включить")}
              </Button>
            ) : (
              (!plugin.connected || plugin.needsAttention) && (
                <Button
                  tone="primary"
                  icon="external"
                  onClick={() =>
                    openExternal(`https://genyxo.com/plugins/${plugin.id}`)
                  }
                >
                  {t("Connect on the site", "Подключить на сайте")}
                </Button>
              )
            )}
          </footer>
        </>
      )}
    </Dialog>
  );
}

export function PluginsView() {
  const { t, explain } = usePreferences();
  const { data, error, loading, reload } = useRemote(api.plugins);
  const [tab, setTab] = useState("all");
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => {
    const refresh = () => void reload();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [reload]);
  const needle = query.trim().toLowerCase();
  const found = data?.items.filter(
    (plugin) =>
      (tab === "all" || plugin.connected) &&
      `${plugin.name} ${plugin.description}`.toLowerCase().includes(needle),
  );
  const plugin = data?.items.find((item) => item.id === opened);
  return (
    <Page
      title={t("Plugins", "Плагины")}
      lead={t(
        "Services Genyxo can use in your chats.",
        "Сервисы, которыми Genyxo может пользоваться в чатах.",
      )}
      action={
        <SearchField
          value={query}
          label={t("Search plugins", "Поиск плагинов")}
          onChange={setQuery}
        />
      }
    >
      <Segments
        label={t("Show", "Показать")}
        value={tab}
        onChange={setTab}
        options={[
          { id: "all", label: t("All", "Все") },
          { id: "connected", label: t("Connected", "Подключённые") },
        ]}
      />
      {loading && !data && <Loading />}
      {error !== null && !data && (
        <Empty
          title={t("Plugins did not load", "Плагины не загрузились")}
          text={explain(error)}
          action={
            <Button onClick={() => void reload()}>
              {t("Try again", "Повторить")}
            </Button>
          }
        />
      )}
      {found?.length === 0 && (
        <Empty
          title={
            tab === "connected" && !needle
              ? t("Nothing is connected yet", "Пока ничего не подключено")
              : t("Nothing found", "Ничего не найдено")
          }
        />
      )}
      {found && found.length > 0 && (
        <ul className="gx-plugins">
          {found.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="gx-plugin"
                onClick={() => setOpened(item.id)}
              >
                <Badge plugin={item} />
                <span>
                  <strong>{item.name}</strong>
                  <small>{item.description}</small>
                </span>
                {item.connected && !item.needsAttention && (
                  <Icon name="check" />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {plugin && (
        <Details
          plugin={plugin}
          onClose={() => setOpened(null)}
          onChanged={reload}
        />
      )}
    </Page>
  );
}
