import type { Draft } from "./chat-store";
import { sendQueue } from "./code-instance";
import { usePreferences } from "./preferences-context";
import type { Queued } from "./send-queue";
import { Button, CopyButton, Icon, IconButton } from "./ui";

export function QueuedMessages({
  chatKey,
  items,
  onEdit,
}: {
  chatKey: string;
  items: readonly Queued[];
  onEdit: (draft: Draft) => void;
}) {
  const { t } = usePreferences();
  const cancel = t("Cancel and edit", "Отменить и изменить");
  if (!items.length) return null;
  return (
    <ul
      className="gx-queue"
      aria-label={t("Queued messages", "Сообщения в очереди")}
    >
      {items.map(({ id, draft, phase }) => {
        const leaving = phase === "sending" || phase === "stopping";
        return (
          <li key={id} className="gx-message is-user" data-phase={phase}>
            {draft.files.length > 0 && (
              <ul className="gx-files">
                {draft.files.map((file, index) => (
                  <li key={`${file.name}-${index}`}>
                    <Icon
                      name={
                        file.mime_type.startsWith("image/") ? "image" : "file"
                      }
                    />
                    <span>{file.name}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="gx-queue-line">
              <CopyButton value={() => draft.text} />
              <IconButton
                icon="close"
                label={cancel}
                tip={cancel}
                disabled={phase === "sending"}
                onClick={() => {
                  const taken = sendQueue.take(chatKey, id);
                  if (taken) onEdit(taken);
                }}
              />
              <div className="gx-bubble">{draft.text}</div>
            </div>
            <div className="gx-queue-foot">
              <span role="status">
                {phase === "failed"
                  ? t("Not sent", "Не отправлено")
                  : leaving
                    ? t("Sending", "Отправляю")
                    : t("In the queue", "В очереди")}
              </span>
              <Button
                disabled={leaving}
                onClick={() => sendQueue.hurry(chatKey, id)}
              >
                {t("Send now", "Отправить сейчас")}
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
