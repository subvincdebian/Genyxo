import { useWorkspace } from "./app-context";
import type { Message } from "./chat-state";
import { usePreferences } from "./preferences-context";
import { waitingText } from "./waiting-text";
import { useNow } from "./WorkLog";

export function Waiting({
  message,
  since,
}: {
  message: Message;
  since: string | null;
}) {
  const { t } = usePreferences();
  const { models } = useWorkspace();
  const now = useNow();
  const line = waitingText(
    {
      step: message.step,
      thought: message.thought,
      model:
        message.model === "auto"
          ? null
          : (models?.items.find((item) => item.id === message.model)?.label ??
            null),
      seconds: since ? (now - Date.parse(since)) / 1_000 : 0,
    },
    t,
  );
  return (
    <span key={line} className="gx-waiting-text" role="status">
      {line}
    </span>
  );
}
