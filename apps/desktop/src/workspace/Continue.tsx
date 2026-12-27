import type { Device } from "@/shared/lib/handoff";
import { useWorkspace } from "./app-context";
import { handoff, useOpenElsewhere } from "./handoff-sync";
import { useTimeAgo } from "./Moment";
import { usePreferences } from "./preferences-context";
import { Icon, IconButton } from "./ui";

export function useDeviceName() {
  const { t } = usePreferences();
  return (device: Device) =>
    ({
      windows: "Windows",
      mac: "Mac",
      browser: t("the site", "сайт"),
      phone: t("the phone", "телефон"),
    })[device];
}

export function Continue() {
  const { t } = usePreferences();
  const { openConversation } = useWorkspace();
  const chat = useOpenElsewhere();
  const ago = useTimeAgo();
  const name = useDeviceName();
  if (!chat) return null;
  return (
    <section
      className="gx-hello gx-resume"
      aria-label={t("Continue the chat", "Продолжить чат")}
    >
      <button
        type="button"
        onClick={() => {
          handoff.dismiss();
          openConversation(chat);
        }}
      >
        <Icon name={chat.device === "browser" ? "globe" : "desktop"} />
        <span>
          <strong>{chat.title || t("New chat", "Новый чат")}</strong>
          <small>
            {name(chat.device)} · {ago(chat.at)}
          </small>
        </span>
        <span>{t("Continue", "Продолжить")}</span>
      </button>
      <IconButton
        icon="close"
        label={t("Hide", "Скрыть")}
        onClick={() => handoff.dismiss()}
      />
    </section>
  );
}
