import { useState, type ReactNode, type Ref } from "react";
import { useRunning, useWorkspace } from "./app-context";
import { useChatActions } from "./chat-actions";
import type { Conversation } from "./contracts";
import { NameDialog } from "./NameDialog";
import { PopoverView } from "./PopoverViews";
import { usePreferences } from "./preferences-context";
import { ShareChat } from "./ShareChat";
import {
  Dialog,
  MenuItems,
  Popover,
  type MenuEntry,
  type PopoverHandle,
} from "./ui";

export type MenuChat = Pick<
  Conversation,
  "id" | "title" | "projectId" | "pinned" | "archived" | "unread" | "section"
>;

export const newSectionId = () => crypto.randomUUID();

function ChatActions({
  chat,
  close,
  onRename,
  onShare,
  onSection,
}: {
  chat: MenuChat;
  close: () => void;
  onRename: () => void;
  onShare: () => void;
  onSection: () => void;
}) {
  const { t } = usePreferences();
  const { changeConversation, deleteConversation, projects, sections } =
    useWorkspace();
  const { fork, copyLink, toWindow } = useChatActions();
  const running = useRunning().has(chat.id);
  const [view, setView] = useState<"main" | "section" | "project">("main");
  const { id } = chat;
  const change = (patch: Parameters<typeof changeConversation>[1]) =>
    void changeConversation(id, patch);
  const back = t("Back to actions", "Назад к действиям");

  if (view === "section")
    return (
      <PopoverView
        key="section"
        title={t("To section", "В раздел")}
        back={back}
        onBack={() => setView("main")}
      >
        <div className="gx-popover-list">
          <MenuItems
            close={close}
            items={[
              ...sections.map((section): MenuEntry => ({
                label: section.name,
                icon: "section",
                checked: section.id === chat.section,
                onSelect: () => change({ section: section.id }),
              })),
              ...(sections.length ? (["-"] as const) : []),
              ...(chat.section
                ? [
                    {
                      label: t("Remove from section", "Убрать из раздела"),
                      icon: "close",
                      onSelect: () => change({ section: null }),
                    } satisfies MenuEntry,
                  ]
                : []),
              {
                label: t("New section…", "Новый раздел…"),
                icon: "plus",
                disabled: sections.length >= 30,
                onSelect: onSection,
              },
            ]}
          />
        </div>
      </PopoverView>
    );
  if (view === "project")
    return (
      <PopoverView
        key="project"
        title={t("To project", "В проект")}
        back={back}
        onBack={() => setView("main")}
      >
        <div className="gx-popover-list">
          <MenuItems
            close={close}
            items={[
              ...(projects ?? [])
                .filter((project) => !project.archived)
                .map((project): MenuEntry => ({
                  label: project.name,
                  icon: "folder",
                  checked: project.id === chat.projectId,
                  onSelect: () => change({ projectId: project.id }),
                })),
              ...(chat.projectId
                ? ([
                    "-",
                    {
                      label: t("Remove from project", "Убрать из проекта"),
                      icon: "close",
                      onSelect: () => change({ projectId: null }),
                    },
                  ] satisfies MenuEntry[])
                : []),
            ]}
          />
          {!projects?.some((project) => !project.archived) && (
            <p className="gx-popover-empty">
              {t("No projects yet", "Проектов пока нет")}
            </p>
          )}
        </div>
      </PopoverView>
    );
  return (
    <PopoverView key="main">
      <div className="gx-popover-list">
        <MenuItems
          close={close}
          items={[
            {
              label: t("Open in the other window", "Открыть в другом окне"),
              icon: "window",
              hotkey: "O",
              disabled: running,
              onSelect: () => toWindow(chat),
            },
            "-",
            {
              label: chat.pinned
                ? t("Unpin", "Открепить")
                : t("Pin", "Закрепить"),
              icon: "pin",
              hotkey: "P",
              onSelect: () => change({ pinned: !chat.pinned }),
            },
            {
              label: chat.unread
                ? t("Mark as read", "Отметить прочитанным")
                : t("Mark as unread", "Отметить непрочитанным"),
              icon: "unread",
              hotkey: "U",
              onSelect: () => change({ unread: !chat.unread }),
            },
            {
              label: t("Rename", "Переименовать"),
              icon: "pencil",
              hotkey: "R",
              onSelect: onRename,
            },
            {
              label: t("Duplicate", "Дублировать"),
              icon: "copy",
              hotkey: "D",
              disabled: running,
              onSelect: () => void fork(chat),
            },
            {
              label: t("Copy link", "Скопировать ссылку"),
              icon: "link",
              hotkey: "C",
              onSelect: () => void copyLink(id),
            },
            {
              label: t("Share…", "Поделиться…"),
              icon: "share",
              hotkey: "S",
              onSelect: onShare,
            },
            "-",
            {
              label: t("To section", "В раздел"),
              icon: "section",
              deeper: true,
              onSelect: () => setView("section"),
            },
            {
              label: t("To project", "В проект"),
              icon: "folder",
              deeper: true,
              onSelect: () => setView("project"),
            },
            "-",
            {
              label: chat.archived
                ? t("Return from archive", "Вернуть из архива")
                : t("Archive", "В архив"),
              icon: "archive",
              hotkey: "A",
              onSelect: () => change({ archived: !chat.archived }),
            },
            {
              label: t("Delete", "Удалить"),
              icon: "trash",
              danger: true,
              hotkey: "Backspace",
              onSelect: () => deleteConversation(chat),
            },
          ]}
        />
      </div>
    </PopoverView>
  );
}

export function ChatMenu({
  chat,
  className,
  label,
  trigger,
  handle,
  onRename,
}: {
  chat: MenuChat;
  className: string;
  label: string;
  trigger: ReactNode;
  handle?: Ref<PopoverHandle>;
  onRename: () => void;
}) {
  const { t } = usePreferences();
  const { changeConversation, saveSections, sections } = useWorkspace();
  const [dialog, setDialog] = useState<"share" | "section" | null>(null);
  return (
    <>
      <Popover
        handle={handle}
        className={className}
        popupClassName="gx-place-menu gx-chat-menu"
        label={label}
        title={t("Actions", "Действия")}
        trigger={trigger}
      >
        {(close) => (
          <ChatActions
            chat={chat}
            close={close}
            onRename={onRename}
            onShare={() => setDialog("share")}
            onSection={() => setDialog("section")}
          />
        )}
      </Popover>
      {dialog === "share" && (
        <Dialog
          title={t("Share chat", "Поделиться чатом")}
          className="is-small"
          onClose={() => setDialog(null)}
        >
          {() => <ShareChat id={chat.id} />}
        </Dialog>
      )}
      {dialog === "section" && (
        <NameDialog
          title={t("New section", "Новый раздел")}
          value=""
          onClose={() => setDialog(null)}
          onSave={(name) => {
            const section = { id: newSectionId(), name: name.slice(0, 60) };
            void saveSections([...sections, section]).then(
              () => changeConversation(chat.id, { section: section.id }),
              () => {},
            );
          }}
        />
      )}
    </>
  );
}
