import { useMemo, useState } from "react";
import { api } from "../api";
import { useWorkspace } from "../app-context";
import type { Memory } from "../contracts";
import { MAX_NOTE } from "../folder-notes";
import { usePreferences } from "../preferences-context";
import { Button, useFeedback } from "../ui";
import { useRemote } from "../use-remote";
import { Loaded, useDates } from "./parts";
import { Records, type Column, type Filter } from "./Records";
import { TextDialog } from "./TextDialog";

const factKey = (item: Memory) => String(item.id);
const factText = (item: Memory) => item.content;

export function MemoryFacts() {
  const { t } = usePreferences();
  const { projects } = useWorkspace();
  const { moment } = useDates();
  const { notify, report } = useFeedback();
  const list = useRemote(api.memories);
  const [editing, setEditing] = useState<Memory | "new" | null>(null);
  const columns = useMemo<readonly Column<Memory>[]>(
    () => [
      {
        id: "fact",
        label: t("Fact", "Факт"),
        value: factText,
        show: (item) => <span title={item.content}>{item.content}</span>,
        fixed: true,
      },
      {
        id: "project",
        label: t("Project", "Проект"),
        value: (item) =>
          item.projectId === null
            ? t("All chats", "Все чаты")
            : (projects?.find(({ id }) => id === item.projectId)?.name ?? ""),
        width: "minmax(5rem, 0.4fr)",
      },
      {
        id: "state",
        label: t("State", "Состояние"),
        value: (item) => (item.enabled ? 1 : 0),
        show: (item) =>
          item.enabled ? t("In use", "Используется") : t("Paused", "На паузе"),
      },
      {
        id: "date",
        label: t("Added", "Добавлен"),
        value: (item) => item.createdAt,
        show: (item) => moment(item.createdAt),
      },
    ],
    [moment, projects, t],
  );
  const filters = useMemo<readonly Filter<Memory>[]>(
    () => [
      {
        id: "project",
        label: t("Project", "Проект"),
        options: [
          {
            id: "none",
            label: t("All chats", "Все чаты"),
            match: (item) => item.projectId === null,
          },
          ...(projects ?? []).map(({ id, name }) => ({
            id: String(id),
            label: name,
            match: (item: Memory) => item.projectId === id,
          })),
        ],
      },
      {
        id: "state",
        label: t("State", "Состояние"),
        options: [
          {
            id: "on",
            label: t("In use", "Используется"),
            match: (item) => item.enabled,
          },
          {
            id: "off",
            label: t("Paused", "На паузе"),
            match: (item) => !item.enabled,
          },
        ],
      },
    ],
    [projects, t],
  );
  const put = (item: Memory) =>
    list.change((data) => ({
      ...data,
      items: [item, ...data.items.filter(({ id }) => id !== item.id)],
    }));
  async function save(item: Memory | "new", content: string) {
    try {
      put(
        await api.saveMemory(
          item === "new" ? { content } : { id: item.id, content },
        ),
      );
    } catch (error) {
      report(error, () => void save(item, content));
    }
  }
  async function pause(items: readonly Memory[], enabled: boolean) {
    try {
      for (const { id } of items) put(await api.saveMemory({ id, enabled }));
    } catch (error) {
      report(error);
      void list.reload();
    }
  }
  async function remove(items: readonly Memory[]) {
    const gone = new Set(items.map(({ id }) => id));
    list.change((data) => ({
      ...data,
      items: data.items.filter(({ id }) => !gone.has(id)),
    }));
    try {
      for (const { id } of items) await api.deleteMemory(id);
      notify(t("Forgotten", "Забыто"), {
        action: {
          label: t("Undo", "Отменить"),
          run: () => void restore(items),
        },
      });
    } catch (error) {
      report(error);
      void list.reload();
    }
  }
  async function restore(items: readonly Memory[]) {
    try {
      for (const { content, enabled, projectId } of items)
        put(
          await api.saveMemory({
            content,
            enabled,
            ...(projectId === null ? {} : { projectId }),
          }),
        );
    } catch (error) {
      report(error, () => void restore(items));
    }
  }
  const add = (
    <Button icon="plus" onClick={() => setEditing("new")}>
      {t("Add", "Добавить")}
    </Button>
  );
  return (
    <>
      <Loaded source={list} rows={6}>
        {({ items }) => (
          <Records
            id="facts"
            label={t("Facts", "Факты")}
            items={items}
            keyOf={factKey}
            nameOf={factText}
            columns={columns}
            filters={filters}
            initial={{ sort: "date", down: true, hidden: ["state"] }}
            busy={list.loading}
            exportName="genyxo-memory"
            tools={add}
            onOpen={setEditing}
            menu={(item) => [
              {
                label: t("Edit", "Изменить"),
                icon: "pencil",
                onSelect: () => setEditing(item),
              },
              {
                label: t("Copy", "Копировать"),
                icon: "copy",
                onSelect: () =>
                  void navigator.clipboard.writeText(item.content),
              },
              {
                label: item.enabled
                  ? t("Pause", "Поставить на паузу")
                  : t("Use again", "Снова использовать"),
                icon: item.enabled ? "stop" : "play",
                onSelect: () => void pause([item], !item.enabled),
              },
              "-",
              {
                label: t("Forget", "Забыть"),
                icon: "trash",
                danger: true,
                onSelect: () => void remove([item]),
              },
            ]}
            bulk={[
              {
                label: t("Pause", "Поставить на паузу"),
                icon: "stop",
                allow: (item) => item.enabled,
                run: (picked) => void pause(picked, false),
              },
              {
                label: t("Forget", "Забыть"),
                icon: "trash",
                danger: true,
                run: (picked) => void remove(picked),
              },
            ]}
            empty={
              <>
                <p>
                  {t(
                    "No facts yet. Genyxo adds them from chats, or add one yourself.",
                    "Фактов пока нет. Genyxo добавит их из чатов, или добавьте сами.",
                  )}
                </p>
                {add}
              </>
            }
          />
        )}
      </Loaded>
      {editing && (
        <TextDialog
          title={
            editing === "new"
              ? t("Remember a fact", "Запомнить факт")
              : t("Edit the fact", "Изменить факт")
          }
          label={t("Fact", "Факт")}
          value={editing === "new" ? "" : editing.content}
          rows={4}
          maxLength={MAX_NOTE}
          onClose={() => setEditing(null)}
          onSave={(content) => void save(editing, content)}
        />
      )}
    </>
  );
}
