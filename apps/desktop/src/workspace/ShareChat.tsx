import { useCallback, useState } from "react";
import { api } from "./api";
import { usePreferences } from "./preferences-context";
import { Button, CopyButton, Icon, Loading, Problem, useFeedback } from "./ui";
import { useRemote } from "./use-remote";

export function ShareChat({ id }: { id: number }) {
  const { t, explain } = usePreferences();
  const { report } = useFeedback();
  const load = useCallback(() => api.shareConversation(id, "status"), [id]);
  const { data, error, reload, change } = useRemote(load);
  const [busy, setBusy] = useState<"create" | "delete" | null>(null);

  async function act(action: "create" | "delete") {
    if (busy) return;
    setBusy(action);
    try {
      const next = await api.shareConversation(id, action);
      change(() => next);
    } catch (reason) {
      report(reason, () => void act(action));
    }
    setBusy(null);
  }

  if (error !== null)
    return <Problem text={explain(error)} onRetry={() => void reload()} />;
  if (!data) return <Loading rows={3} shape="lines" />;
  if (!data.url)
    return (
      <div className="gx-share">
        <p>
          {t(
            "Anyone with the link will be able to read this chat up to now. Later messages, your files and account stay private.",
            "По ссылке любой сможет прочитать этот чат до текущего момента. Новые сообщения, ваши файлы и аккаунт останутся закрытыми.",
          )}
        </p>
        <Button
          tone="primary"
          icon="link"
          data-autofocus
          busy={busy === "create"}
          onClick={() => void act("create")}
        >
          {t("Create public link", "Создать публичную ссылку")}
        </Button>
      </div>
    );
  return (
    <div className="gx-share">
      <div className="gx-share-link">
        <Icon name="globe" />
        <input
          readOnly
          data-autofocus
          value={data.url}
          aria-label={t("Public link", "Публичная ссылка")}
          onFocus={(event) => event.target.select()}
        />
        <CopyButton value={() => data.url ?? ""} />
      </div>
      <p>
        {data.current
          ? t(
              "Anyone with the link can read the chat up to its last message.",
              "По ссылке любой может прочитать чат до последнего сообщения.",
            )
          : t(
              "The chat has new messages. They are not visible by the link yet.",
              "В чате есть новые сообщения. По ссылке их пока не видно.",
            )}
      </p>
      <footer>
        <Button
          tone="danger"
          busy={busy === "delete"}
          onClick={() => void act("delete")}
        >
          {t("Turn off the link", "Отключить ссылку")}
        </Button>
        {!data.current && (
          <Button
            tone="primary"
            busy={busy === "create"}
            onClick={() => void act("create")}
          >
            {t("Add new messages", "Добавить новые")}
          </Button>
        )}
      </footer>
    </div>
  );
}
