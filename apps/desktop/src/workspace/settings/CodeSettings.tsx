import { useMemo, useState } from "react";
import { useWorkspace } from "../app-context";
import type { AgentMode } from "../code-agent";
import { codeApi, type CodeCopy, type CodeProject } from "../code-api";
import { pinFolder, usePinnedFolders } from "../local-marks";
import {
  archiveDays,
  changeOwn,
  cleanPrefix,
  ownDefaults,
  useOwn,
} from "../own-settings";
import { stopPhone, stopPhones, usePhones } from "../phone-link";
import { usePreferences } from "../preferences-context";
import { Button, Icon, Loading, Problem, Segments, useFeedback } from "../ui";
import { useExplain } from "../use-code-explain";
import { useFolders } from "../use-folders";
import { useRemote } from "../use-remote";
import { ResetAll, Section, Select, Setting, SubLink, useSize } from "./parts";
import { usePlace } from "./place";
import { Records, type Column, type Filter } from "./Records";

const folderKey = (item: CodeProject) => item.id;
const noFolders: readonly CodeProject[] = [];
const rightsOf = (item: CodeProject) => (item.trusted ? item.mode : "closed");

function Folders() {
  const { t } = usePreferences();
  const { notify, confirm } = useFeedback();
  const explain = useExplain();
  const { folders, error, reload, pick, put, forget } = useFolders();
  const pinned = usePinnedFolders();
  const pins = pinned.join();
  const items = folders ?? noFolders;
  const names = useMemo<Readonly<Record<string, string>>>(
    () => ({
      closed: t("Closed for the agent", "Закрыта для агента"),
      ask: t("Asks before changes", "Спрашивает перед правками"),
      edits: t("Edits without questions", "Правит без вопросов"),
      full: t("Full access", "Полный доступ"),
    }),
    [t],
  );
  const columns = useMemo<readonly Column<CodeProject>[]>(() => {
    const marks = new Set(pins.split(","));
    return [
      {
        id: "name",
        label: t("Folder", "Папка"),
        value: (item) => item.name,
        show: (item) => (
          <span className="gx-cell">
            <Icon
              name={
                marks.has(item.id) ? "pin" : item.host ? "server" : "folder"
              }
            />
            <span>{item.name}</span>
          </span>
        ),
        fixed: true,
        width: "minmax(8rem, 0.7fr)",
      },
      {
        id: "path",
        label: t("Path", "Путь"),
        value: (item) => item.path,
        show: (item) => <span title={item.path}>{item.path}</span>,
        width: "minmax(6rem, 1fr)",
      },
      {
        id: "rights",
        label: t("Rights", "Права"),
        value: (item) => names[rightsOf(item)],
      },
    ];
  }, [names, pins, t]);
  const filters = useMemo<readonly Filter<CodeProject>[]>(() => {
    const marks = new Set(pins.split(","));
    return [
      {
        id: "rights",
        label: t("Rights", "Права"),
        options: Object.entries(names).map(([id, label]) => ({
          id,
          label,
          match: (item) => rightsOf(item) === id,
        })),
      },
      {
        id: "place",
        label: t("Where", "Где"),
        options: [
          {
            id: "here",
            label: t("This computer", "Этот компьютер"),
            match: (item) => !item.host,
          },
          {
            id: "server",
            label: t("Server", "Сервер"),
            match: (item) => Boolean(item.host),
          },
        ],
      },
      {
        id: "pin",
        label: t("Pinned", "Закреплённые"),
        options: [
          {
            id: "yes",
            label: t("Pinned", "Закреплённые"),
            match: (item) => marks.has(item.id),
          },
        ],
      },
    ];
  }, [names, pins, t]);
  if (error !== null && !folders)
    return <Problem text={explain(error)} onRetry={() => void reload()} />;
  if (!folders) return <Loading rows={5} shape="facts" />;
  const failed = (reason: unknown) =>
    notify(explain(reason), { tone: "error" });
  const russian = t("en", "ru") === "ru";
  async function allow(item: CodeProject, mode: AgentMode) {
    try {
      if (!item.trusted && !(await codeApi.trust(item.id, russian))) return;
      if (await codeApi.mode(item.id, mode, russian))
        put({ ...item, trusted: true, mode });
      await reload();
    } catch (reason) {
      failed(reason);
    }
  }
  const remove = (picked: readonly CodeProject[]) =>
    confirm({
      title:
        picked.length === 1
          ? t(
              `Remove ${picked[0].name} from Genyxo?`,
              `Убрать ${picked[0].name} из Genyxo?`,
            )
          : t(
              `Remove folders: ${picked.length}?`,
              `Убрать папки: ${picked.length}?`,
            ),
      text: t(
        "Files on the disk stay. The agent loses access.",
        "Файлы на диске останутся. Агент потеряет доступ.",
      ),
      action: t("Remove", "Убрать"),
      onConfirm: () =>
        void (async () => {
          for (const item of picked) await forget(item, () => {});
        })(),
    });
  function move(item: CodeProject, by: number) {
    const order = items.map(folderKey);
    const at = order.indexOf(item.id);
    order.splice(at, 1);
    order.splice(Math.max(0, at + by), 0, item.id);
    codeApi.move(order).then(reload, failed);
  }
  const add = (
    <Button icon="plus" onClick={() => void pick(() => {})}>
      {t("Add", "Добавить")}
    </Button>
  );
  return (
    <Records
      id="folders"
      label={t("Folders", "Папки")}
      items={items}
      keyOf={folderKey}
      nameOf={(item) => item.name}
      text={(item) => `${item.name} ${item.path} ${item.host ?? ""}`}
      columns={columns}
      filters={filters}
      tools={add}
      menu={(item) => [
        ...(["ask", "edits", "full"] as const).map((mode) => ({
          label: names[mode],
          checked: rightsOf(item) === mode,
          onSelect: () => void allow(item, mode),
        })),
        "-",
        {
          label: pinned.includes(item.id)
            ? t("Unpin", "Открепить")
            : t("Pin", "Закрепить"),
          icon: "pin",
          onSelect: () => pinFolder(item.id, !pinned.includes(item.id)),
        },
        {
          label: t("Move up", "Выше"),
          disabled: items[0].id === item.id,
          onSelect: () => move(item, -1),
        },
        {
          label: t("Move down", "Ниже"),
          disabled: items.at(-1)?.id === item.id,
          onSelect: () => move(item, 1),
        },
        ...(item.host
          ? []
          : [
              {
                label: t("Show in Explorer", "Показать в Проводнике"),
                icon: "external" as const,
                onSelect: () => void codeApi.reveal(item.id).catch(failed),
              },
            ]),
        {
          label: t("Copy the path", "Скопировать путь"),
          icon: "copy",
          onSelect: () => void navigator.clipboard.writeText(item.path),
        },
        "-",
        {
          label: t("Remove from Genyxo", "Убрать из Genyxo"),
          icon: "trash",
          danger: true,
          onSelect: () => remove([item]),
        },
      ]}
      bulk={[
        {
          label: t("Pin", "Закрепить"),
          icon: "pin",
          run: (picked) => {
            for (const item of picked) pinFolder(item.id, true);
          },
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
              "No folders yet. Add one to work with code.",
              "Папок пока нет. Добавьте папку, чтобы работать с кодом.",
            )}
          </p>
          {add}
        </>
      }
    />
  );
}

const copyKey = (item: CodeCopy) => item.name;
const noCopies: readonly CodeCopy[] = [];
function Copies() {
  const { t } = usePreferences();
  const size = useSize();
  const { notify, confirm } = useFeedback();
  const explain = useExplain();
  const list = useRemote(codeApi.worktrees);
  const items = list.data ?? noCopies;
  const columns = useMemo<readonly Column<CodeCopy>[]>(
    () => [
      {
        id: "name",
        label: t("Branch", "Ветка"),
        value: (item) => item.branch ?? item.name,
        show: (item) => (
          <span title={item.path}>{item.branch ?? item.name}</span>
        ),
        fixed: true,
      },
      {
        id: "source",
        label: t("Folder", "Папка"),
        value: (item) => item.source,
        width: "minmax(5rem, 0.6fr)",
      },
      {
        id: "edits",
        label: t("Unsaved edits", "Несохранённые правки"),
        value: (item) => item.edits ?? 0,
        show: (item) => item.edits ?? "—",
        end: true,
      },
      {
        id: "size",
        label: t("Size", "Размер"),
        value: (item) => item.bytes,
        show: (item) => size(item.bytes),
        end: true,
      },
    ],
    [size, t],
  );
  const filters = useMemo<readonly Filter<CodeCopy>[]>(
    () => [
      {
        id: "edits",
        label: t("Edits", "Правки"),
        options: [
          {
            id: "clean",
            label: t("Without edits", "Без правок"),
            match: (item) => item.edits === 0,
          },
          {
            id: "dirty",
            label: t("With edits", "С правками"),
            match: (item) => item.edits !== 0,
          },
        ],
      },
    ],
    [t],
  );
  if (!list.data)
    return list.error === null ? (
      <Loading rows={4} shape="facts" />
    ) : (
      <Problem text={explain(list.error)} onRetry={() => void list.reload()} />
    );
  const remove = (picked: readonly CodeCopy[]) =>
    confirm({
      title:
        picked.length === 1
          ? t("Delete the copy?", "Удалить копию?")
          : t(
              `Delete copies: ${picked.length}?`,
              `Удалить копии: ${picked.length}?`,
            ),
      text: t(
        "The branch and its commits stay in the main folder.",
        "Ветка и её коммиты останутся в основной папке.",
      ),
      action: t("Delete", "Удалить"),
      onConfirm: () =>
        void (async () => {
          try {
            for (const item of picked) await codeApi.removeWorktree(item.name);
          } catch (reason) {
            notify(explain(reason), { tone: "error" });
          }
          await list.reload();
        })(),
    });
  return (
    <Records
      id="copies"
      label={t("Separate copies", "Отдельные копии")}
      items={items}
      keyOf={copyKey}
      nameOf={(item) => item.branch ?? item.name}
      text={(item) => `${item.branch ?? ""} ${item.name} ${item.source}`}
      columns={columns}
      filters={filters}
      initial={{ sort: "size", down: true }}
      busy={list.loading}
      menu={(item) => [
        {
          label: t("Copy the path", "Скопировать путь"),
          icon: "copy",
          onSelect: () => void navigator.clipboard.writeText(item.path),
        },
        "-",
        {
          label: item.edits
            ? t("There are unsaved edits", "Есть несохранённые правки")
            : t("Delete the copy", "Удалить копию"),
          icon: "trash",
          danger: true,
          disabled: item.edits !== 0,
          onSelect: () => remove([item]),
        },
      ]}
      bulk={[
        {
          label: t("Delete", "Удалить"),
          icon: "trash",
          danger: true,
          allow: (item) => item.edits === 0,
          run: remove,
        },
      ]}
      empty={t(
        "No separate copies. They appear when you open a branch in a copy.",
        "Отдельных копий нет. Они появляются, когда ветка открыта в копии.",
      )}
    />
  );
}

function Phones() {
  const { t } = usePreferences();
  const phones = usePhones();
  if (!phones.length)
    return (
      <Setting
        id="phone"
        label={t("Access from the phone", "Доступ с телефона")}
        note={t(
          "Turned on in the menu of a code session. Now nothing is connected",
          "Включается в меню сессии кода. Сейчас ничего не подключено",
        )}
      />
    );
  return (
    <>
      {phones.map(({ key, title, link }) => (
        <Setting
          key={key}
          id="phone"
          label={title || t("Code session", "Сессия кода")}
          note={
            link.paired
              ? t("The phone is connected", "Телефон подключён")
              : t("Waiting for the phone", "Ждёт телефон")
          }
        >
          <Button onClick={() => void stopPhone(key)}>
            {t("Disconnect", "Отключить")}
          </Button>
        </Setting>
      ))}
      {phones.length > 1 && (
        <Setting label={t("All phones", "Все телефоны")}>
          <Button onClick={() => void stopPhones()}>
            {t("Disconnect all", "Отключить все")}
          </Button>
        </Setting>
      )}
    </>
  );
}

export function CodeSettings() {
  const { t } = usePreferences();
  const { sub } = usePlace();
  const own = useOwn();
  const { openSettings } = useWorkspace();
  const [prefix, setPrefix] = useState(own.prefix);
  if (sub === "folders") return <Folders />;
  if (sub === "copies") return <Copies />;
  const start = t("Start of branch names", "Начало имён веток");
  const work = t("How the agent’s steps look", "Как показывать шаги агента");
  const archive = t("Archive old sessions", "Убирать старые сессии в архив");
  const changed =
    own.prefix !== ownDefaults.prefix ||
    own.work !== ownDefaults.work ||
    own.archive !== ownDefaults.archive;
  const clean = cleanPrefix(prefix);
  return (
    <>
      <Section>
        <SubLink
          id="folders"
          to="folders"
          label={t("Folders and rights", "Папки и права")}
          note={t(
            "Where the agent may read and change files",
            "Где агент может читать и менять файлы",
          )}
        />
        <SubLink
          id="copies"
          to="copies"
          label={t("Separate copies", "Отдельные копии")}
          note={t(
            "Branches opened next to the main folder",
            "Ветки, открытые рядом с основной папкой",
          )}
        />
      </Section>
      <Section>
        <Setting
          id="branch-prefix"
          label={start}
          note={
            clean
              ? t(`For example, ${clean}new-page`, `Например, ${clean}new-page`)
              : t(
                  "Added to new branches, for example feature/",
                  "Добавляется к новым веткам, например feature/",
                )
          }
        >
          <input
            className="gx-input gx-short"
            value={prefix}
            maxLength={40}
            spellCheck={false}
            placeholder="feature/"
            aria-label={start}
            onChange={(event) => setPrefix(event.target.value)}
            onBlur={() => {
              setPrefix(clean);
              changeOwn({ prefix: clean });
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.currentTarget.blur();
            }}
          />
        </Setting>
        <Setting id="work-view" label={work}>
          <Segments
            label={work}
            value={own.work}
            onChange={(value) => changeOwn({ work: value })}
            options={[
              { id: "live", label: t("While working", "Пока работает") },
              { id: "open", label: t("Open", "Раскрыты") },
              { id: "closed", label: t("Folded", "Свёрнуты") },
            ]}
          />
        </Setting>
        <Setting
          id="archive-old"
          label={archive}
          note={t(
            "Pinned and unread ones stay",
            "Закреплённые и непрочитанные останутся",
          )}
        >
          <Select
            label={archive}
            value={String(own.archive)}
            onChange={(value) => changeOwn({ archive: Number(value) })}
            options={archiveDays.map((days) => ({
              id: String(days),
              label: days
                ? t(`After ${days} days`, `Через ${days} дней`)
                : t("Never", "Никогда"),
            }))}
          />
        </Setting>
      </Section>
      <Section>
        <Phones />
        <Setting
          label={t("Keep the computer awake", "Не давать компьютеру уснуть")}
          note={t(
            "While the agent is working or always",
            "Пока агент работает или всегда",
          )}
        >
          <Button onClick={() => openSettings("desktop")}>
            {t("Open", "Открыть")}
          </Button>
        </Setting>
      </Section>
      {changed && (
        <ResetAll
          onReset={() => {
            setPrefix(ownDefaults.prefix);
            changeOwn({
              prefix: ownDefaults.prefix,
              work: ownDefaults.work,
              archive: ownDefaults.archive,
            });
          }}
        />
      )}
    </>
  );
}
