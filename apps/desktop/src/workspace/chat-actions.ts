import { useCallback } from "react";
import { api } from "./api";
import { useWorkspace } from "./app-context";
import { emptyDraft } from "./chat-store";
import { codeStore } from "./code-instance";
import { isTask } from "./code-store";
import type { Conversation } from "./contracts";
import { usePreferences } from "./preferences-context";
import { useFeedback } from "./ui";
import { openInOtherWindow } from "./windows";

const recordOf = (conversationId: number) =>
  codeStore.tasks().find((item) => item.conversationId === conversationId);

export function codeTaskOf(conversationId: number): string | null {
  const record = recordOf(conversationId);
  return record && isTask(record) ? record.projectId : null;
}
export function chatFolderOf(conversationId: number): string | null {
  const record = recordOf(conversationId);
  return record && !isTask(record) ? record.projectId : null;
}

type Target = Pick<Conversation, "id" | "title" | "projectId">;

export function useChatActions() {
  const { t } = usePreferences();
  const { notify, report } = useFeedback();
  const { chats, navigate, openConversation, refreshConversations } =
    useWorkspace();

  const open = useCallback(
    (target: Target) => {
      if (codeTaskOf(target.id) !== null)
        navigate({ page: "code", task: chats.open(target) });
      else openConversation(target);
    },
    [chats, navigate, openConversation],
  );

  const fork = useCallback(
    async (source: Target, messageId?: number, text = ""): Promise<void> => {
      const name = source.title || t("New chat", "Новый чат");
      const title = `${name.slice(0, 100)} ${messageId ? t("(fork)", "(ветка)") : t("(copy)", "(копия)")}`;
      try {
        const copy = await api.forkConversation(source.id, title, messageId);
        const record = recordOf(source.id);
        if (record) codeStore.adopt(copy.id, record);
        if (text) chats.saveDraft(chats.open(copy), { ...emptyDraft, text });
        open(copy);
        void refreshConversations();
      } catch (error) {
        report(error, () => void fork(source, messageId, text));
      }
    },
    [chats, open, refreshConversations, report, t],
  );

  const copyLink = useCallback(
    async (id: number): Promise<void> => {
      try {
        const { url } = await api.shareConversation(id, "link");
        await navigator.clipboard.writeText(url ?? "");
        notify(
          t(
            "Link copied. It opens only in your account.",
            "Ссылка скопирована. Она открывается только в вашем аккаунте.",
          ),
        );
      } catch (error) {
        report(error, () => void copyLink(id));
      }
    },
    [notify, report, t],
  );

  const toWindow = useCallback(
    (target: Target) =>
      void openInOtherWindow(target, codeTaskOf(target.id) !== null).catch(
        (error: unknown) => report(error),
      ),
    [report],
  );

  return { open, fork, copyLink, toWindow };
}
