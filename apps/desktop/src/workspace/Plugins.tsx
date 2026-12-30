import { useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import { useWorkspace, type PluginsLocation } from "./app-context";
import { byName, filterGroup, includesText } from "./catalog-filters";
import type { Connection, Plugin, Plugins } from "./contracts";
import { PluginLogo } from "./PluginLogo";
import { PluginPage } from "./PluginPage";
import { PluginSettings } from "./PluginSettings";
import {
  CatalogHead,
  Crumbs,
  EditorDialog,
  isInstalled,
  SectionTitle,
  Tabs,
  usePluginActions,
} from "./plugin-tools";
import { usePreferences } from "./preferences-context";
import { RemoteProblem } from "./RemoteProblem";
import { SkillsCatalog, SkillsPreview } from "./Skills";
import {
  Empty,
  FilterMenu,
  Icon,
  IconButton,
  Loading,
  Menu,
  NoMatches,
  SearchField,
  Spinner,
  useFeedback,
} from "./ui";
import { useKept, useKeptScroll } from "./use-kept";
import { usePins } from "./use-pins";
import { useRemote, type Remote } from "./use-remote";
import "./plugins.css";

const sectionSize = 6;
const russian: Readonly<Record<string, readonly [string, string]>> = {
  popular: ["Популярные", "Самые полезные и известные плагины."],
  new: ["Новые", "Недавно добавленные плагины."],
  "small-business": [
    "Малый бизнес",
    "Продажи, платежи, сайты и расписание прямо из чата.",
  ],
  developer: ["Разработка", "Код, задачи, базы данных и публикация."],
  productivity: ["Продуктивность", "Документы, календари, задачи и заметки."],
  communication: ["Общение", "Почта, чаты, встречи и контакты."],
  design: ["Дизайн и медиа", "Макеты, референсы, изображения, видео и 3D."],
  finance: ["Финансы и крипта", "Платежи и данные рынков."],
  entertainment: ["Музыка и досуг", "Музыка, подкасты и викторины."],
};

type Actions = ReturnType<typeof usePluginActions>;
type Pins = ReturnType<typeof usePins>;
const recommended = [
  "gmail",
  "google-calendar",
  "google-drive",
  "github",
  "notion",
  "slack",
  "linear",
  "figma",
];
type PluginState = "connected" | "available" | "soon";
const stateOf = (plugin: Plugin): PluginState =>
  isInstalled(plugin)
    ? "connected"
    : plugin.status === "unconfigured" || plugin.status === "unavailable"
      ? "soon"
      : "available";

function PluginRow({
  plugin,
  actions,
  pins,
}: {
  plugin: Plugin;
  actions: Actions;
  pins: Pins;
}) {
  const { t } = usePreferences();
  const { navigate } = useWorkspace();
  const open = () => navigate({ page: "plugins", plugin: plugin.id });
  const badge =
    plugin.status === "unavailable"
      ? t("No public API", "Нет открытого API")
      : plugin.status === "unconfigured"
        ? t("Soon", "Скоро")
        : plugin.needsAttention
          ? t("Reconnect", "Переподключить")
          : null;
  return (
    <li className="px-row" data-status={plugin.status}>
      <button type="button" className="px-row-main" onClick={open}>
        <span className="px-tile">
          <PluginLogo id={plugin.id} />
        </span>
        <span className="px-copy">
          <strong>
            <span>{plugin.name}</span>
            {badge && (
              <em className={plugin.needsAttention ? "is-warning" : undefined}>
                {badge}
              </em>
            )}
            {isInstalled(plugin) && pins.has(plugin.id) && <Icon name="pin" />}
          </strong>
          <small>{plugin.description}</small>
        </span>
      </button>
      {isInstalled(plugin) ? (
        <Menu
          className="gx-icon-button"
          label={t(`Actions for ${plugin.name}`, `Действия с ${plugin.name}`)}
          trigger={<Icon name="more" />}
          items={[
            plugin.needsAttention
              ? {
                  label: t("Reconnect", "Переподключить"),
                  icon: "retry",
                  onSelect: () => actions.connect(plugin),
                }
              : {
                  label: t("Try now", "Попробовать"),
                  icon: "compose",
                  onSelect: () => actions.tryNow(plugin),
                },
            {
              label: pins.has(plugin.id)
                ? t("Unpin", "Открепить")
                : t("Pin", "Закрепить"),
              icon: "pin",
              onSelect: () => pins.toggle(plugin.id, !pins.has(plugin.id)),
            },
            {
              label: t("Manage", "Настроить"),
              icon: "settings",
              onSelect: open,
            },
            "-",
            {
              label: t("Disconnect", "Отключить"),
              icon: "trash",
              danger: true,
              onSelect: () => actions.disconnect(plugin),
            },
          ]}
        />
      ) : plugin.configured ? (
        <button
          type="button"
          className="gx-icon-button"
          aria-label={t(`Connect ${plugin.name}`, `Подключить ${plugin.name}`)}
          title={t("Connect", "Подключить")}
          disabled={actions.busy === plugin.id}
          onClick={() => actions.connect(plugin)}
        >
          {actions.busy === plugin.id ? <Spinner /> : <Icon name="plus" />}
        </button>
      ) : (
        <IconButton
          icon="lock"
          label={t(`About ${plugin.name}`, `О плагине ${plugin.name}`)}
          onClick={open}
        />
      )}
    </li>
  );
}

function ConnectionEditor({
  connection,
  onClose,
  onSaved,
}: {
  connection: Connection | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = usePreferences();
  const [name, setName] = useState(connection?.name ?? "");
  const [endpoint, setEndpoint] = useState(connection?.endpoint ?? "");
  const [apiKey, setApiKey] = useState("");
  return (
    <EditorDialog
      title={t("Custom API or webhook", "Свой API или вебхук")}
      ready={Boolean(name.trim()) && /^https:\/\/\S+$/.test(endpoint.trim())}
      save={() =>
        api.saveConnection({
          ...(connection ? { id: connection.id } : {}),
          name: name.trim(),
          endpoint: endpoint.trim(),
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        })
      }
      onClose={onClose}
      onSaved={onSaved}
    >
      <label className="gx-field">
        <span>{t("Name", "Название")}</span>
        <input
          className="gx-input"
          data-autofocus
          value={name}
          maxLength={100}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className="gx-field">
        <span>{t("HTTPS address", "Адрес HTTPS")}</span>
        <input
          className="gx-input"
          type="url"
          spellCheck={false}
          placeholder="https://example.com/api"
          value={endpoint}
          onChange={(event) => setEndpoint(event.target.value)}
        />
      </label>
      <label className="gx-field">
        <span>
          {connection?.hasKey
            ? t("New API key (optional)", "Новый ключ API (необязательно)")
            : t("API key (optional)", "Ключ API (необязательно)")}
        </span>
        <input
          className="gx-input"
          type="password"
          autoComplete="off"
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
        />
      </label>
      <p className="gx-note">
        {t(
          "The key is stored encrypted on the server. Saving does not check the connection.",
          "Ключ хранится на сервере в зашифрованном виде. При сохранении связь не проверяется.",
        )}
      </p>
    </EditorDialog>
  );
}

function PersonalPlugins({
  needle,
  creating,
  onCreate,
  onCreated,
}: {
  needle: string;
  creating: boolean;
  onCreate: () => void;
  onCreated: () => void;
}) {
  const { t } = usePreferences();
  const { confirm, notify, report } = useFeedback();
  const { data, error, reload } = useRemote(api.connections);
  const [editing, setEditing] = useState<Connection | null>(null);
  const shown = data?.items.filter((item) =>
    `${item.name} ${item.endpoint}`.toLowerCase().includes(needle),
  );
  const remove = (item: Connection) =>
    void api.deleteConnection(item.id).then(
      () => {
        notify(t("Deleted", "Удалено"));
        return reload();
      },
      (failure: unknown) => report(failure, () => remove(item)),
    );
  return (
    <section className="px-section">
      <SectionTitle>{t("Your collection", "Ваша коллекция")}</SectionTitle>
      {!data && error === null && <Loading rows={4} shape="plugins" />}
      {!data && error !== null && (
        <RemoteProblem
          title={t("Your plugins did not load", "Ваши плагины не загрузились")}
          error={error}
          site="https://genyxo.com/plugins?scope=personal"
          onRetry={reload}
        />
      )}
      {shown && (
        <ul className="px-list">
          {shown.map((item) => (
            <li key={item.id} className="px-row">
              <button
                type="button"
                className="px-row-main"
                onClick={() => setEditing(item)}
              >
                <span className="px-tile">
                  <Icon name="code" />
                </span>
                <span className="px-copy">
                  <strong>
                    <span>{item.name}</span>
                  </strong>
                  <small>{item.endpoint}</small>
                </span>
              </button>
              <Menu
                className="gx-icon-button"
                label={t(`Actions for ${item.name}`, `Действия с ${item.name}`)}
                trigger={<Icon name="more" />}
                items={[
                  {
                    label: t("Edit", "Изменить"),
                    icon: "pencil",
                    onSelect: () => setEditing(item),
                  },
                  "-",
                  {
                    label: t("Delete", "Удалить"),
                    icon: "trash",
                    danger: true,
                    onSelect: () =>
                      confirm({
                        title: t("Delete connection?", "Удалить подключение?"),
                        text: t(
                          `The address and key of “${item.name}” will be deleted.`,
                          `Адрес и ключ «${item.name}» будут удалены.`,
                        ),
                        action: t("Delete", "Удалить"),
                        onConfirm: () => remove(item),
                      }),
                  },
                ]}
              />
            </li>
          ))}
          <li className="px-row">
            <button type="button" className="px-row-main" onClick={onCreate}>
              <span className="px-tile is-dashed">
                <Icon name="plus" />
              </span>
              <span className="px-copy">
                <strong>
                  <span>
                    {t("Custom API or webhook", "Свой API или вебхук")}
                  </span>
                </strong>
                <small>
                  {t(
                    "Store an HTTPS address and key for your tools",
                    "Сохраните адрес HTTPS и ключ для своих инструментов",
                  )}
                </small>
              </span>
            </button>
          </li>
        </ul>
      )}
      {(creating || editing) && (
        <ConnectionEditor
          key={editing?.id ?? "new"}
          connection={editing}
          onClose={() => {
            setEditing(null);
            onCreated();
          }}
          onSaved={reload}
        />
      )}
    </section>
  );
}

function PluginsCatalog({
  view,
  remote: { data, error, reload },
  actions,
}: {
  view: PluginsLocation;
  remote: Remote<Plugins>;
  actions: Actions;
}) {
  const { t } = usePreferences();
  const { navigate } = useWorkspace();
  const all = !view.tab && !view.personal && !view.list && !view.plugin;
  const place = `plugins.${view.list ?? (view.personal ? "personal" : (view.tab ?? "all"))}`;
  const [query, setQuery] = useKept(`${place}.query`, "");
  const [creating, setCreating] = useState(view.create ?? false);
  const pins = usePins("plugin");
  const [state, setState] = useKept<PluginState | "all">(
    `${place}.state`,
    "all",
  );
  const [sort, setSort] = useKept<"popular" | "name">(
    `${place}.sort`,
    "popular",
  );

  const plugin = data?.items.find((item) => item.id === view.plugin);
  if (view.plugin && plugin && view.settings)
    return (
      <PluginSettings
        key={plugin.id}
        plugin={plugin}
        categories={plugin.categories
          .filter((id) => id !== "popular")
          .map(
            (id) => data?.categories.find((item) => item.id === id)?.name ?? id,
          )
          .join(", ")}
        actions={actions}
        reload={reload}
      />
    );
  if (view.plugin && plugin)
    return (
      <PluginPage
        key={plugin.id}
        plugin={plugin}
        actions={actions}
        reload={reload}
      />
    );

  const needle = query.trim().toLowerCase();
  const items = data?.items ?? [];
  const installed = pins.first(items.filter(isInstalled), (item) => item.id);
  const suggested = recommended
    .flatMap((id) => items.filter((item) => item.id === id))
    .concat(items.filter((item) => item.categories.includes("popular")))
    .filter(
      (item, index, all) =>
        all.indexOf(item) === index && stateOf(item) === "available",
    )
    .slice(0, 4);
  const nameOf = (category: { id: string; name: string }) =>
    t(category.name, russian[category.id]?.[0] ?? category.name);
  const category = data?.categories.find((item) => item.id === view.list);
  const listed =
    view.list === "installed"
      ? t("Your plugins", "Ваши плагины")
      : category && nameOf(category);
  const match = (list: readonly Plugin[]) =>
    list
      .filter(
        (item) =>
          (state === "all" || stateOf(item) === state) &&
          includesText(needle, item.name, item.description),
      )
      .sort(
        sort === "name"
          ? byName((item) => item.name)
          : (first, second) =>
              Number(second.categories.includes("popular")) -
              Number(first.categories.includes("popular")),
      );
  const rows = (list: readonly Plugin[]) => (
    <ul className="px-list">
      {list.map((item) => (
        <PluginRow key={item.id} plugin={item} actions={actions} pins={pins} />
      ))}
    </ul>
  );
  const search = (
    <div className="px-find">
      <SearchField
        value={query}
        label={t("Search plugins", "Поиск плагинов")}
        onChange={setQuery}
      />
      {!view.personal && (
        <FilterMenu
          groups={[
            ...(view.list === "installed"
              ? []
              : [
                  filterGroup(
                    t("Status", "Статус"),
                    state,
                    [
                      ["all", t("All", "Все")],
                      ["connected", t("Connected", "Подключённые")],
                      ["available", t("Available", "Доступные")],
                      ["soon", t("Soon", "Скоро")],
                    ],
                    setState,
                  ),
                ]),
            filterGroup(
              t("Sort", "Сортировка"),
              sort,
              [
                ["popular", t("Popular first", "Сначала популярные")],
                ["name", t("Name", "По названию")],
              ],
              setSort,
            ),
          ]}
        />
      )}
    </div>
  );
  const problem = !data && error !== null && (
    <RemoteProblem
      title={t("Plugins did not load", "Плагины не загрузились")}
      error={error}
      site="https://genyxo.com/plugins"
      onRetry={reload}
    />
  );
  const nothing =
    needle || state !== "all" ? (
      <NoMatches
        onReset={() => {
          setQuery("");
          setState("all");
        }}
      />
    ) : (
      <Empty
        title={
          view.list === "installed" && !needle
            ? t("No plugins connected yet", "Плагины пока не подключены")
            : t("Nothing found", "Ничего не найдено")
        }
        text={
          view.list === "installed" && !needle
            ? t(
                "Connect a plugin and every chat can use it.",
                "Подключите плагин, и он станет доступен во всех чатах.",
              )
            : t("Try another name.", "Попробуйте другое название.")
        }
      />
    );
  const notice = data && !data.available && (
    <p className="px-notice" role="note">
      {t(
        "Plugins that need an account are switched off on the Genyxo server for now. The rest already work.",
        "Плагины с аккаунтом пока выключены на сервере Genyxo. Остальные уже работают.",
      )}
    </p>
  );

  if (view.plugin || view.list) {
    const list = match(
      category
        ? items.filter((item) => item.categories.includes(category.id))
        : installed,
    );
    return (
      <>
        <Crumbs />
        {!data && error === null && (
          <Loading
            rows={view.plugin ? 5 : 8}
            shape={view.plugin ? "detail" : "plugins"}
          />
        )}
        {problem}
        {data && listed && (
          <>
            <div className="px-hero">
              <h1>{listed}</h1>
              <p>
                {category
                  ? t(
                      category.description,
                      russian[category.id]?.[1] ?? category.description,
                    )
                  : t(
                      "Manage access or disconnect at any time.",
                      "Настройте доступ или отключите в любой момент.",
                    )}
              </p>
            </div>
            {search}
            {notice}
            {list.length
              ? rows(category ? list : pins.first(list, (item) => item.id))
              : nothing}
          </>
        )}
        {data && !listed && nothing}
      </>
    );
  }

  const flat = needle !== "" || state !== "all" || sort === "name";
  const found = flat ? match(items) : [];
  return (
    <>
      <CatalogHead tab={all ? "all" : "connectors"}>
        <IconButton
          icon="settings"
          label={t("Manage installed", "Управление установленными")}
          onClick={() => navigate({ page: "plugins", list: "installed" })}
        />
        <Menu
          className="gx-button is-primary"
          label={t("Add", "Добавить")}
          trigger={
            <>
              {t("Add", "Добавить")}
              <Icon name="down" />
            </>
          }
          items={[
            {
              label: t("Browse connectors", "Каталог коннекторов"),
              icon: "plugin",
              onSelect: () => navigate({ page: "plugins", tab: "connectors" }),
            },
            {
              label: t("Browse skills", "Каталог навыков"),
              icon: "spark",
              onSelect: () => navigate({ page: "plugins", tab: "skills" }),
            },
            {
              label: t("Custom API or webhook", "Свой API или вебхук"),
              icon: "code",
              onSelect: () =>
                view.personal
                  ? setCreating(true)
                  : navigate({ page: "plugins", personal: true, create: true }),
            },
          ]}
        />
      </CatalogHead>
      <div className="px-hero">
        <h1>{t("Plugins", "Плагины")}</h1>
        <p>
          {t(
            "Connect plugins so Genyxo can work with your tools",
            "Подключите плагины, чтобы Genyxo работал с вашими сервисами",
          )}
        </p>
      </div>
      {search}
      <section className="px-installed">
        <SectionTitle
          onOpen={() => navigate({ page: "plugins", list: "installed" })}
        >
          {t("Your plugins", "Ваши плагины")}
        </SectionTitle>
        <div className="px-strip">
          {!data && error === null && <Loading rows={4} shape="logos" />}
          {installed.map((item) => (
            <button
              key={item.id}
              type="button"
              className="px-tile is-large"
              data-attention={item.needsAttention || undefined}
              aria-label={item.name}
              title={[item.name, item.account].filter(Boolean).join(" · ")}
              onClick={() => navigate({ page: "plugins", plugin: item.id })}
            >
              <PluginLogo id={item.id} />
            </button>
          ))}
          {data && !installed.length && (
            <p>
              {t(
                "Your connected apps will appear here.",
                "Здесь появятся подключённые сервисы.",
              )}
            </p>
          )}
        </div>
      </section>
      {!all && (
        <Tabs
          className="px-scope"
          label={t("Show", "Показать")}
          value={view.personal ? "personal" : "public"}
          options={[
            { id: "public", label: t("Public", "Публичные") },
            { id: "personal", label: t("Personal", "Личные") },
          ]}
          onChange={(value) =>
            navigate(
              value === "personal"
                ? { page: "plugins", personal: true }
                : { page: "plugins", tab: "connectors" },
            )
          }
        />
      )}
      {notice}
      {view.personal ? (
        <PersonalPlugins
          needle={needle}
          creating={creating}
          onCreate={() => setCreating(true)}
          onCreated={() => setCreating(false)}
        />
      ) : (
        <>
          {!data && error === null && <Loading rows={8} shape="plugins" />}
          {problem}
          {flat && data ? (
            <section className="px-section">
              <SectionTitle>{t("Results", "Результаты")}</SectionTitle>
              {found.length ? rows(found) : nothing}
              {all && needle && <SkillsPreview query={query.trim()} />}
            </section>
          ) : (
            <>
              {suggested.length > 0 && (
                <section className="px-section">
                  <SectionTitle>{t("Recommended", "Рекомендуем")}</SectionTitle>
                  {rows(suggested)}
                </section>
              )}
              {all && data && <SkillsPreview query="" />}
              {data?.categories.map((item) => {
                const list = items.filter((entry) =>
                  entry.categories.includes(item.id),
                );
                return (
                  list.length > 0 && (
                    <section key={item.id} className="px-section">
                      <SectionTitle
                        onOpen={() =>
                          navigate({ page: "plugins", list: item.id })
                        }
                      >
                        {nameOf(item)}
                      </SectionTitle>
                      {rows(list.slice(0, sectionSize))}
                    </section>
                  )
                );
              })}
            </>
          )}
        </>
      )}
    </>
  );
}

function Place({
  id,
  ready,
  children,
}: {
  id: string;
  ready: boolean;
  children: ReactNode;
}) {
  const scroll = useKeptScroll(id, ready);
  return (
    <div className="gx-scroll" {...scroll}>
      {children}
    </div>
  );
}

export function PluginsView({ view }: { view: PluginsLocation }) {
  const remote = useRemote(api.plugins);
  const { reload } = remote;
  const actions = usePluginActions(reload);
  useEffect(() => {
    const refresh = () => void reload();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [reload]);
  const place = `plugins/${view.personal ? "personal" : view.tab}/${view.list}/${view.plugin}/${view.settings ?? false}`;
  return (
    <Place
      key={place}
      id={place}
      ready={view.tab === "skills" || remote.data !== null}
    >
      <div className="gx-page px-page">
        {view.tab === "skills" ? (
          <SkillsCatalog scope={view.scope ?? "popular"} />
        ) : (
          <PluginsCatalog view={view} remote={remote} actions={actions} />
        )}
      </div>
    </Place>
  );
}
