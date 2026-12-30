import { useRef, type ReactNode } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import type { Plugin, PluginPolicy } from "./contracts";
import { openExternal } from "./Markdown";
import { PluginLogo } from "./PluginLogo";
import { TokenForm } from "./PluginPage";
import { Crumbs, isInstalled, type usePluginActions } from "./plugin-tools";
import { usePreferences } from "./preferences-context";
import { Button, Icon, Menu } from "./ui";

const site = "https://genyxo.com";
const githubAccess = "https://github.com/settings/applications";

export function PluginSettings({
  plugin,
  categories,
  actions,
  reload,
}: {
  plugin: Plugin;
  categories: string;
  actions: ReturnType<typeof usePluginActions>;
  reload: () => Promise<void>;
}) {
  const { t, locale } = usePreferences();
  const { navigate } = useWorkspace();
  const form = useRef<HTMLDivElement>(null);
  const installed = isInstalled(plugin);
  const busy = actions.busy === plugin.id;
  const policies: Readonly<
    Record<PluginPolicy, Readonly<{ label: string; hint: string }>>
  > = {
    ask: {
      label: t("Always ask", "Всегда спрашивать"),
      hint: t(
        "Confirm every action that changes data",
        "Подтверждать каждое действие, которое меняет данные",
      ),
    },
    "low-risk": {
      label: t("Allow low-risk actions", "Разрешить безопасные действия"),
      hint: t(
        "Sending, paying and deleting still ask",
        "Отправка, оплата и удаление всё равно спросят",
      ),
    },
  };
  const connect = () => {
    if (!plugin.token) return actions.connect(plugin);
    form.current?.scrollIntoView({ block: "center" });
    form.current?.querySelector<HTMLElement>("input")?.focus();
  };
  const state = plugin.needsAttention
    ? t("Access has expired", "Доступ истёк")
    : installed
      ? t("Connected", "Подключён")
      : plugin.configured
        ? t("Not connected", "Не подключён")
        : plugin.status === "unavailable"
          ? t("No public API", "Нет открытого API")
          : t("In development", "В разработке");
  const link = (label: string, url: string) => (
    <button type="button" className="px-link" onClick={() => openExternal(url)}>
      {label}
    </button>
  );
  const facts: readonly (readonly [string, ReactNode])[] = [
    [
      t("Connected", "Подключён"),
      plugin.connectedAt
        ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(
            new Date(plugin.connectedAt),
          )
        : null,
    ],
    [t("Category", "Категория"), categories],
    [t("Developer", "Разработчик"), plugin.developer],
    [t("Version", "Версия"), plugin.version],
    [t("Sign-in method", "Способ входа"), plugin.authorization],
    [
      t("Website", "Сайт сервиса"),
      plugin.website && link(plugin.website, plugin.website),
    ],
    [
      t("Privacy policy", "Политика конфиденциальности"),
      link(
        t("View privacy policy", "Открыть политику конфиденциальности"),
        `${site}/policies/privacy-policy`,
      ),
    ],
    [
      t("Terms of use", "Условия использования"),
      link(
        t("View terms", "Открыть условия"),
        `${site}/policies/terms-of-service`,
      ),
    ],
  ];
  return (
    <div className="px-detail">
      <Crumbs plugin={plugin.id} />
      <header className="px-detail-head">
        <span className="px-tile is-hero">
          <PluginLogo id={plugin.id} />
        </span>
        <div>
          <h1>{plugin.name}</h1>
          <p>{plugin.description}</p>
        </div>
        <Button
          onClick={() => navigate({ page: "plugins", plugin: plugin.id })}
        >
          {t("View details", "О плагине")}
        </Button>
        {installed ? (
          <Button
            tone="danger"
            busy={busy}
            onClick={() => actions.disconnect(plugin)}
          >
            {t("Disconnect", "Отключить")}
          </Button>
        ) : (
          plugin.configured && (
            <Button tone="primary" icon="plus" busy={busy} onClick={connect}>
              {t("Connect", "Подключить")}
            </Button>
          )
        )}
      </header>

      {installed && (
        <section className="px-block">
          <h2>{t("Connected account", "Подключённый аккаунт")}</h2>
          <div className="px-card px-account">
            <div>
              <span className="px-avatar" aria-hidden="true">
                {(plugin.account ?? plugin.name).slice(0, 1).toUpperCase()}
              </span>
              <span className="px-copy">
                <strong>{plugin.account ?? plugin.name}</strong>
                <small data-expired={plugin.needsAttention || undefined}>
                  {state}
                </small>
              </span>
              <Menu
                className="gx-icon-button"
                label={t("Account actions", "Действия с аккаунтом")}
                disabled={busy}
                trigger={<Icon name="more" />}
                items={[
                  ...(plugin.open
                    ? []
                    : ([
                        {
                          label: t(
                            "Reconnect or switch account",
                            "Переподключить или сменить аккаунт",
                          ),
                          icon: "retry",
                          onSelect: connect,
                        },
                        "-",
                      ] as const)),
                  {
                    label: t("Disconnect", "Отключить"),
                    icon: "trash",
                    danger: true,
                    onSelect: () => actions.disconnect(plugin),
                  },
                ]}
              />
            </div>
          </div>
        </section>
      )}
      {installed && (
        <div className="px-card px-allow">
          <Icon name="settings" />
          <div className="px-copy">
            <strong>{t("Permission", "Разрешения")}</strong>
            <small>{policies[plugin.policy].hint}</small>
          </div>
          <Menu
            className="gx-button is-quiet"
            label={`${t("Permission", "Разрешения")}: ${policies[plugin.policy].label}`}
            disabled={busy}
            trigger={
              <>
                {policies[plugin.policy].label}
                <Icon name="down" />
              </>
            }
            items={(["ask", "low-risk"] as const).map((id) => ({
              ...policies[id],
              checked: id === plugin.policy,
              onSelect: () => {
                if (id !== plugin.policy)
                  void actions.act(
                    plugin,
                    () => api.setPluginPolicy(plugin.id, id),
                    t("Saved", "Сохранено"),
                  );
              },
            }))}
          />
        </div>
      )}
      {installed && plugin.id === "github" && (
        <div className="px-card px-allow">
          <Icon name="folder" />
          <div className="px-copy">
            <strong>{t("Repository access", "Доступ к репозиториям")}</strong>
            <small>
              {t(
                "GitHub decides which repositories Genyxo can see",
                "Какие репозитории видит Genyxo, решает GitHub",
              )}
            </small>
          </div>
          <Button icon="external" onClick={() => openExternal(githubAccess)}>
            {t("Configure on GitHub", "Настроить на GitHub")}
          </Button>
        </div>
      )}
      {plugin.token && plugin.configured && (
        <div ref={form}>
          <TokenForm plugin={plugin} reload={reload} />
        </div>
      )}

      {plugin.apps.length > 0 && (
        <section className="px-block">
          <h2>{t("Uses", "Использует")}</h2>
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
                <small>{state}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {plugin.tools.length > 0 && (
        <section className="px-block">
          <h2>{t("Tools", "Инструменты")}</h2>
          <ul className="px-card px-tools">
            {plugin.tools.map((tool) => (
              <li key={tool.name}>
                <span>{tool.name}</span>
                <small>
                  {tool.readOnly
                    ? t("Read-only", "Только чтение")
                    : t("Asks first", "Сначала спросит")}
                </small>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="px-block">
        <h2>{t("Details", "Сведения")}</h2>
        <dl className="px-card">
          {facts.map(
            ([label, value]) =>
              value && (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ),
          )}
        </dl>
      </section>
    </div>
  );
}
