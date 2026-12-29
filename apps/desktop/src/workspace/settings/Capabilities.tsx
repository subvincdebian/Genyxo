import { useMemo, useState } from "react";
import { useWorkspace } from "../app-context";
import { toolIds, type SiteRule, type ToolId } from "../contracts";
import { changeOwn, ownDefaults, useOwn } from "../own-settings";
import { usePreferences } from "../preferences-context";
import { Button, Icon, Segments, Switch, useFeedback } from "../ui";
import { DiskFiles } from "./DiskFiles";
import { Loaded, ResetAll, Section, Select, Setting, SubLink } from "./parts";
import { usePlace } from "./place";
import { Records, type Column, type Filter } from "./Records";
import { readHosts, siteHost } from "./site-list";
import { TextDialog } from "./TextDialog";
import { useAccountPrefs } from "./use-account-prefs";

type Account = ReturnType<typeof useAccountPrefs>;
const MAX_SITES = 200;
const siteKey = (item: SiteRule) => item.host;
const noRules: readonly SiteRule[] = [];

function Outdated() {
  const { t } = usePreferences();
  return (
    <p className="gx-set-note" role="status">
      {t(
        "These choices will start working after the Genyxo server is updated.",
        "Этот выбор заработает после обновления сервера Genyxo.",
      )}
    </p>
  );
}

function Sites({ source, save }: Account) {
  const { t } = usePreferences();
  const { notify } = useFeedback();
  const [dialog, setDialog] = useState<"add" | "import" | SiteRule | null>(
    null,
  );
  const sites = source.data?.sites;
  const list = sites?.list ?? noRules;
  const put = (next: readonly SiteRule[]) =>
    save({ sites: { only: sites?.only ?? false, list: next } });
  const columns = useMemo<readonly Column<SiteRule>[]>(
    () => [
      {
        id: "host",
        label: t("Site", "Сайт"),
        value: (item) => item.host,
        fixed: true,
      },
      {
        id: "access",
        label: t("Access", "Доступ"),
        value: (item) => (item.allow ? 1 : 0),
        show: (item) => (
          <span className="gx-cell">
            <Icon name={item.allow ? "check" : "lock"} />
            <span>
              {item.allow ? t("Allowed", "Разрешён") : t("Blocked", "Закрыт")}
            </span>
          </span>
        ),
      },
    ],
    [t],
  );
  const filters = useMemo<readonly Filter<SiteRule>[]>(
    () => [
      {
        id: "access",
        label: t("Access", "Доступ"),
        options: [
          {
            id: "allow",
            label: t("Allowed", "Разрешён"),
            match: (item) => item.allow,
          },
          {
            id: "deny",
            label: t("Blocked", "Закрыт"),
            match: (item) => !item.allow,
          },
        ],
      },
    ],
    [t],
  );
  const add = (hosts: readonly string[], allow: boolean) => {
    const known = new Map(list.map((item) => [item.host, item.allow]));
    for (const host of hosts)
      if (known.has(host) || known.size < MAX_SITES) known.set(host, allow);
    void put([...known].map(([host, on]) => ({ host, allow: on })));
  };
  const remove = (items: readonly SiteRule[]) => {
    const gone = new Set(items.map(({ host }) => host));
    void put(list.filter(({ host }) => !gone.has(host))).then((saved) => {
      if (saved)
        notify(t("Removed", "Удалено"), {
          action: { label: t("Undo", "Отменить"), run: () => void put(list) },
        });
    });
  };
  const allowOnly = sites?.only ?? false;
  const mode = t("Other sites", "Остальные сайты");
  const setAccess = (items: readonly SiteRule[], allow: boolean) => {
    const picked = new Set(items.map(({ host }) => host));
    void put(
      list.map((item) => (picked.has(item.host) ? { ...item, allow } : item)),
    );
  };
  const buttons = (
    <>
      <Button icon="plus" onClick={() => setDialog("add")}>
        {t("Add", "Добавить")}
      </Button>
      <Button onClick={() => setDialog("import")}>
        {t("Add a list", "Добавить списком")}
      </Button>
    </>
  );
  return (
    <Loaded source={source}>
      {(data) => (
        <>
          {!data.full && <Outdated />}
          <Section
            note={t(
              "A rule covers the site and everything inside it. The closest rule wins.",
              "Правило действует на сайт и всё, что внутри него. Побеждает самое точное.",
            )}
          >
            <Setting id="sites-mode" label={mode}>
              <Segments
                label={mode}
                value={allowOnly ? "deny" : "allow"}
                onChange={(value) =>
                  void save({ sites: { only: value === "deny", list } })
                }
                options={[
                  { id: "allow", label: t("Allowed", "Разрешены") },
                  { id: "deny", label: t("Blocked", "Закрыты") },
                ]}
              />
            </Setting>
          </Section>
          <Records
            id="sites"
            label={t("Sites for the agent", "Сайты для агента")}
            items={list}
            keyOf={siteKey}
            nameOf={siteKey}
            columns={columns}
            filters={filters}
            exportName="genyxo-sites"
            tools={buttons}
            onOpen={setDialog}
            menu={(item) => [
              {
                label: item.allow
                  ? t("Block", "Закрыть")
                  : t("Allow", "Разрешить"),
                icon: item.allow ? "lock" : "check",
                onSelect: () => setAccess([item], !item.allow),
              },
              {
                label: t("Edit", "Изменить"),
                icon: "pencil",
                onSelect: () => setDialog(item),
              },
              {
                label: t("Copy", "Копировать"),
                icon: "copy",
                onSelect: () => void navigator.clipboard.writeText(item.host),
              },
              "-",
              {
                label: t("Remove", "Убрать"),
                icon: "trash",
                danger: true,
                onSelect: () => remove([item]),
              },
            ]}
            bulk={[
              {
                label: t("Allow", "Разрешить"),
                icon: "check",
                run: (items) => setAccess(items, true),
              },
              {
                label: t("Block", "Закрыть"),
                icon: "lock",
                run: (items) => setAccess(items, false),
              },
              {
                label: t("Remove", "Убрать"),
                icon: "trash",
                danger: true,
                run: remove,
              },
            ]}
            empty={
              <>
                <p>
                  {t(
                    "No rules yet. Add a site to allow or block it.",
                    "Правил пока нет. Добавьте сайт, чтобы разрешить или закрыть его.",
                  )}
                </p>
                <span className="gx-set-actions">{buttons}</span>
              </>
            }
          />
          {dialog !== null && (
            <TextDialog
              title={
                dialog === "add"
                  ? allowOnly
                    ? t("Allow a site", "Разрешить сайт")
                    : t("Block a site", "Закрыть сайт")
                  : dialog === "import"
                    ? allowOnly
                      ? t("Allow a list of sites", "Разрешить список сайтов")
                      : t("Block a list of sites", "Закрыть список сайтов")
                    : t("Edit the site", "Изменить сайт")
              }
              label={t("Site address", "Адрес сайта")}
              placeholder={
                dialog === "import" ? "github.com\nwikipedia.org" : "github.com"
              }
              value={typeof dialog === "object" ? dialog.host : ""}
              rows={dialog === "import" ? 8 : undefined}
              maxLength={dialog === "import" ? 20_000 : 300}
              check={(value) =>
                (
                  dialog === "import"
                    ? readHosts(value).length
                    : siteHost(value)
                )
                  ? null
                  : t(
                      "Enter an address like github.com.",
                      "Введите адрес вида github.com.",
                    )
              }
              action={
                typeof dialog === "object"
                  ? undefined
                  : allowOnly
                    ? t("Allow", "Разрешить")
                    : t("Block", "Закрыть")
              }
              onClose={() => setDialog(null)}
              onSave={(value) => {
                const hosts =
                  dialog === "import"
                    ? readHosts(value)
                    : [siteHost(value) ?? ""];
                if (typeof dialog !== "object") add(hosts, allowOnly);
                else
                  void put([
                    ...list.filter(
                      ({ host }) => host !== dialog.host && host !== hosts[0],
                    ),
                    { host: hosts[0], allow: dialog.allow },
                  ]);
              }}
            />
          )}
        </>
      )}
    </Loaded>
  );
}

export function Capabilities() {
  const { t } = usePreferences();
  const { sub } = usePlace();
  const { models, ownModels, setDefaultModel, setModel } = useWorkspace();
  const own = useOwn();
  const account = useAccountPrefs();
  const { source, save } = account;
  if (sub === "sites") return <Sites {...account} />;
  const names: Readonly<Record<ToolId, readonly [string, string]>> = {
    web: [
      t("Internet search", "Поиск в интернете"),
      t(
        "Fresh news, prices and pages. A chat with “Search” always uses it",
        "Свежие новости, цены и страницы. Режим «Поиск» работает всегда",
      ),
    ],
    browser: [
      t("Open pages and click", "Открывать страницы и нажимать"),
      t(
        "The agent walks through sites in its own browser",
        "Агент ходит по сайтам в своём браузере",
      ),
    ],
    code: [
      t("Files, tables and charts", "Файлы, таблицы и графики"),
      t(
        "Calculates, builds charts and prepares documents",
        "Считает, строит графики и готовит документы",
      ),
    ],
    media: [
      t("Pictures and video", "Картинки и видео"),
      t("Draws and edits by your request", "Рисует и правит по просьбе"),
    ],
    recall: [
      t("Search in past chats", "Поиск в прошлых чатах"),
      t(
        "Finds what you discussed before",
        "Находит то, что вы обсуждали раньше",
      ),
    ],
    live: [
      t("Live information", "Живые данные"),
      t(
        "Weather, exchange rates, places and time",
        "Погода, курсы валют, места и время",
      ),
    ],
    tasks: [
      t("Create scheduled tasks", "Создавать задачи по расписанию"),
      t(
        "Reminders and repeated work right from a chat",
        "Напоминания и повторяющаяся работа прямо из чата",
      ),
    ],
  };
  const model = t("Model for new chats", "Модель для новых чатов");
  const next = t("Suggest what to ask next", "Предлагать, что спросить дальше");
  return (
    <>
      <Loaded source={source} rows={7}>
        {(data) => (
          <>
            {!data.full && <Outdated />}
            <Section>
              <Setting id="default-model" label={model}>
                <Select
                  label={model}
                  value={data.defaultModel ?? ""}
                  disabled={!models}
                  onChange={(id) => {
                    void save({ defaultModel: id || null }).then((saved) => {
                      if (!saved) return;
                      setDefaultModel(id || null);
                      if (id) setModel(id);
                    });
                  }}
                  options={[
                    {
                      id: "",
                      label: t("The last chosen", "Последняя выбранная"),
                    },
                    ...(models &&
                    !models.items.some(({ id }) => id === models.auto)
                      ? [
                          {
                            id: models.auto,
                            label: t("Automatic", "Автоматически"),
                          },
                        ]
                      : []),
                    ...(models?.items.map(({ id, label }) => ({ id, label })) ??
                      []),
                  ]}
                  groups={
                    ownModels.length
                      ? [
                          {
                            label: t("Your key", "Ваш ключ"),
                            options: ownModels.map(({ id, label }) => ({
                              id,
                              label,
                            })),
                          },
                        ]
                      : undefined
                  }
                />
              </Setting>
              <Setting id="suggestions" label={next}>
                <Switch
                  label={next}
                  checked={own.suggest}
                  onChange={(suggest) => changeOwn({ suggest })}
                />
              </Setting>
            </Section>
            <Section
              title={t("What Genyxo may use", "Чем Genyxo может пользоваться")}
            >
              {toolIds.map((id) => (
                <Setting
                  key={id}
                  id={`tool-${id}`}
                  label={names[id][0]}
                  note={names[id][1]}
                >
                  <Switch
                    label={names[id][0]}
                    checked={data.tools[id]}
                    onChange={(on) =>
                      void save({ tools: { ...data.tools, [id]: on } })
                    }
                  />
                </Setting>
              ))}
              <SubLink
                id="sites"
                to="sites"
                label={t("Sites for the agent", "Сайты для агента")}
                note={
                  data.sites.only
                    ? t("Only allowed ones", "Только разрешённые")
                    : t("Which ones it may open", "Какие можно открывать")
                }
                value={data.sites.list.length || undefined}
              />
            </Section>
            {(toolIds.some((id) => !data.tools[id]) ||
              data.defaultModel !== null ||
              !own.suggest) && (
              <ResetAll
                onReset={() => {
                  changeOwn({ suggest: ownDefaults.suggest });
                  setDefaultModel(null);
                  void save({
                    defaultModel: null,
                    tools: Object.fromEntries(
                      toolIds.map((id) => [id, true]),
                    ) as Record<ToolId, boolean>,
                  });
                }}
              />
            )}
          </>
        )}
      </Loaded>
      <DiskFiles />
    </>
  );
}
