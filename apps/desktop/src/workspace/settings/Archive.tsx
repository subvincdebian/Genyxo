import { useCallback, useMemo, useState } from "react";
import { api } from "../api";
import { useWorkspace } from "../app-context";
import type { Conversation } from "../contracts";
import { usePreferences } from "../preferences-context";
import { sides } from "../side-instance";
import { Button, useFeedback } from "../ui";
import { useRemote } from "../use-remote";
import { Loaded, useDates } from "./parts";
import { Records, type Column, type Filter } from "./Records";

const chatKey = (item: Conversation) => String(item.id);

export function Archive() {
  const { t } = usePreferences();
  const { report, notify, confirm } = useFeedback();
  const {
    openConversation,
    openSettings,
    projects,
    refreshConversations,
    chats,
  } = useWorkspace();
  const { moment } = useDates();
  const [older, setOlder] = useState(false);
  const load = useCallback(() => api.conversations({ archived: true }), []);
  const list = useRemote(load);
  const nameOf = (item: Conversation) =>
    item.title || t("New chat", "Новый чат");
  const columns = useMemo<readonly Column<Conversation>[]>(
    () => [
      {
        id: "name",
        label: t("Chat", "Чат"),
        value: (item) => item.title || t("New chat", "Новый чат"),
        fixed: true,
      },
      {
        id: "project",
        label: t("Project", "Проект"),
        value: (item) =>
          projects?.find(({ id }) => id === item.projectId)?.name ?? "",
      },
      {
        id: "date",
        label: t("Last message", "Последнее сообщение"),
        value: (item) => item.lastActivityAt,
        show: (item) => moment(item.lastActivityAt),
      },
    ],
    [moment, projects, t],
  );
  const filters = useMemo<readonly Filter<Conversation>[]>(
    () =>
      projects?.length
        ? [
            {
              id: "project",
              label: t("Project", "Проект"),
              options: [
                {
                  id: "none",
                  label: t("Without a project", "Без проекта"),
                  match: (item) => item.projectId === null,
                },
                ...projects.map(({ id, name }) => ({
                  id: String(id),
                  label: name,
                  match: (item: Conversation) => item.projectId === id,
                })),
              ],
            },
          ]
        : [],
    [projects, t],
  );
  async function act(
    items: readonly Conversation[],
    run: (item: Conversation) => Promise<unknown>,
    done: () => void,
  ) {
    const gone = new Set(items.map(({ id }) => id));
    list.change((data) => ({
      ...data,
      items: data.items.filter(({ id }) => !gone.has(id)),
    }));
    const results = await Promise.allSettled(items.map(run));
    const failed = results.find(({ status }) => status === "rejected");
    if (failed?.status === "rejected") {
      report(failed.reason);
      await list.reload();
    } else done();
    await refreshConversations();
  }
  const restore = (items: readonly Conversation[]) =>
    void act(
      items,
      ({ id }) => api.updateConversation(id, { archived: false }),
      () =>
        notify(t("Returned to the list", "Возвращено в список"), {
          action: {
            label: t("Undo", "Отменить"),
            run: () =>
              void Promise.allSettled(
                items.map(({ id }) =>
                  api.updateConversation(id, { archived: true }),
                ),
              ).then(async () => {
                await Promise.all([list.reload(), refreshConversations()]);
              }),
          },
        }),
    );
  const remove = (items: readonly Conversation[]) =>
    confirm({
      title:
        items.length === 1
          ? t("Delete chat?", "Удалить чат?")
          : t(
              `Delete chats: ${items.length}?`,
              `Удалить чаты: ${items.length}?`,
            ),
      text: t(
        "You can restore them for 30 days.",
        "Их можно вернуть в течение 30 дней.",
      ),
      action: t("Delete", "Удалить"),
      onConfirm: () =>
        void act(
          items,
          async ({ id }) => {
            await api.deleteConversation(id);
            sides.forget(id);
            if (chats.find(id)) chats.remove(id);
          },
          () => notify(t("Deleted", "Удалено")),
        ),
    });
  const open = (item: Conversation) => {
    openConversation(item);
    openSettings(null);
  };
  async function more() {
    setOlder(true);
    try {
      const page = await api.conversations({
        archived: true,
        offset: list.data?.items.length ?? 0,
      });
      list.change((data) => ({
        items: [...data.items, ...page.items],
        hasMore: page.hasMore,
      }));
    } catch (error) {
      report(error, () => void more());
    } finally {
      setOlder(false);
    }
  }
  return (
    <div data-setting="archive">
      <Loaded source={list} rows={6}>
        {({ items, hasMore }) => (
          <Records
            id="archive"
            label={t("Archived chats", "Архив чатов")}
            items={items}
            keyOf={chatKey}
            nameOf={nameOf}
            columns={columns}
            filters={filters}
            initial={{ sort: "date", down: true }}
            onOpen={open}
            menu={(item) => [
              {
                label: t("Open the chat", "Открыть чат"),
                icon: "chat",
                onSelect: () => open(item),
              },
              {
                label: t("Restore", "Вернуть"),
                icon: "undo",
                onSelect: () => restore([item]),
              },
              "-",
              {
                label: t("Delete the chat", "Удалить чат"),
                icon: "trash",
                danger: true,
                onSelect: () => remove([item]),
              },
            ]}
            bulk={[
              {
                label: t("Restore", "Вернуть"),
                icon: "undo",
                run: restore,
              },
              {
                label: t("Delete", "Удалить"),
                icon: "trash",
                danger: true,
                run: remove,
              },
            ]}
            more={
              hasMore && (
                <Button tone="plain" busy={older} onClick={() => void more()}>
                  {t("Show more", "Показать ещё")}
                </Button>
              )
            }
            empty={t(
              "The archive is empty. Chats you archive will appear here.",
              "Архив пуст. Здесь появятся чаты, которые вы уберёте в архив.",
            )}
          />
        )}
      </Loaded>
    </div>
  );
}
