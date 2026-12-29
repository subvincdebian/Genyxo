import { useMemo } from "react";
import { api } from "../api";
import { useWorkspace } from "../app-context";
import type { Trashed } from "../contracts";
import { usePreferences } from "../preferences-context";
import { Icon, useFeedback, type IconName } from "../ui";
import { useRemote } from "../use-remote";
import { Loaded, useDates } from "./parts";
import { Records, type Column, type Filter } from "./Records";

const icons: Readonly<Record<Trashed["kind"], IconName>> = {
  chat: "chat",
  project: "folder",
  library: "file",
};
const keyOf = (item: Trashed) => `${item.kind}-${item.id}`;

export function Deleted() {
  const { t } = usePreferences();
  const { moment } = useDates();
  const { notify, report } = useFeedback();
  const { refreshConversations, refreshProjects } = useWorkspace();
  const list = useRemote(api.trash);
  const untitled = t("New chat", "Новый чат");
  const kinds = useMemo<Readonly<Record<Trashed["kind"], string>>>(
    () => ({
      chat: t("Chat", "Чат"),
      project: t("Project", "Проект"),
      library: t("File", "Файл"),
    }),
    [t],
  );
  const columns = useMemo<readonly Column<Trashed>[]>(
    () => [
      {
        id: "name",
        label: t("Name", "Название"),
        value: (item) => item.name || untitled,
        show: (item) => (
          <span className="gx-cell">
            <Icon name={icons[item.kind]} />
            <span title={item.name}>{item.name || untitled}</span>
          </span>
        ),
        fixed: true,
      },
      {
        id: "kind",
        label: t("Type", "Тип"),
        value: (item) => kinds[item.kind],
      },
      {
        id: "date",
        label: t("Deleted", "Удалено"),
        value: (item) => item.deletedAt,
        show: (item) => moment(item.deletedAt),
      },
      {
        id: "expires",
        label: t("Kept until", "Хранится до"),
        value: (item) => item.expiresAt,
        show: (item) => moment(item.expiresAt),
      },
    ],
    [kinds, moment, t, untitled],
  );
  const filters = useMemo<readonly Filter<Trashed>[]>(
    () => [
      {
        id: "kind",
        label: t("Type", "Тип"),
        options: (["chat", "project", "library"] as const).map((kind) => ({
          id: kind,
          label: kinds[kind],
          match: (item) => item.kind === kind,
        })),
      },
    ],
    [kinds, t],
  );
  const restore = (items: readonly Trashed[]) =>
    void Promise.allSettled(
      items.map(({ kind, id }) => api.restore(kind, id)),
    ).then((results) => {
      const failure = results.find((item) => item.status === "rejected");
      if (failure) report(failure.reason);
      else notify(t("Restored", "Восстановлено"));
      void list.reload();
      void refreshConversations();
      void refreshProjects().catch(() => {});
    });
  const action = {
    label: t("Restore", "Восстановить"),
    icon: "undo" as const,
  };
  return (
    <>
      <p className="gx-set-note">
        {t(
          "Deleted chats, projects and files stay here for 30 days, then disappear for good.",
          "Удалённые чаты, проекты и файлы хранятся здесь 30 дней, затем исчезают навсегда.",
        )}
      </p>
      <Loaded source={list} rows={6}>
        {({ items }) => (
          <Records
            id="deleted"
            label={t("Recently deleted", "Недавно удалённые")}
            items={items}
            keyOf={keyOf}
            nameOf={(item) => item.name || untitled}
            columns={columns}
            filters={filters}
            initial={{ sort: "date", down: true }}
            busy={list.loading}
            menu={(item) => [{ ...action, onSelect: () => restore([item]) }]}
            bulk={[{ ...action, run: restore }]}
            empty={t("Nothing was deleted lately.", "Недавно ничего не удаляли.")}
          />
        )}
      </Loaded>
    </>
  );
}
