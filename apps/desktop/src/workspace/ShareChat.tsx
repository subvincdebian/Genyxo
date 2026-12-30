import { useCallback, useRef, useState, type KeyboardEvent } from "react";
import { api } from "./api";
import { usePreferences } from "./preferences-context";
import {
  Button,
  CopyButton,
  Icon,
  Loading,
  Problem,
  Spinner,
  useFeedback,
} from "./ui";
import { useRemote } from "./use-remote";

export function ShareChat({ id }: { id: number }) {
  const { t, explain } = usePreferences();
  const { report } = useFeedback();
  const choices = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    const [shared, own] = await Promise.all([
      api.shareConversation(id, "status"),
      api.shareConversation(id, "link"),
    ]);
    return { shared, own: own.url };
  }, [id]);
  const { data, error, reload, change } = useRemote(load);
  const [busy, setBusy] = useState<"private" | "public" | "refresh" | null>(
    null,
  );

  async function act(next: "private" | "public" | "refresh") {
    if (busy) return;
    setBusy(next);
    try {
      const shared = await api.shareConversation(
        id,
        next === "private" ? "delete" : "create",
      );
      change((now) => ({ own: now?.own ?? null, shared }));
    } catch (reason) {
      report(reason, () => void act(next));
    }
    setBusy(null);
  }

  if (error !== null)
    return <Problem text={explain(error)} onRetry={() => void reload()} />;
  if (!data) return <Loading rows={3} shape="lines" />;
  const { shared, own } = data;
  const now = shared.url ? "public" : "private";
  const link = shared.url ?? own;
  const move = (event: KeyboardEvent) => {
    if (!event.key.startsWith("Arrow")) return;
    event.preventDefault();
    event.stopPropagation();
    choices.current
      ?.querySelector<HTMLElement>('[role="radio"]:not(:focus)')
      ?.focus();
  };
  const options = [
    {
      value: "private",
      icon: "lock",
      label: t("Private", "Личный"),
      hint: t(
        "Only your account has access",
        "Доступ только у вашего аккаунта",
      ),
    },
    {
      value: "public",
      icon: "globe",
      label: t("Public", "Публичный"),
      hint: t(
        "Anyone with the link can view",
        "Прочитать может любой, у кого есть ссылка",
      ),
    },
  ] as const;
  return (
    <div className="gx-share">
      <div
        ref={choices}
        className="gx-share-choices"
        role="radiogroup"
        aria-label={t("Who can open the chat", "Кто может открыть чат")}
        aria-busy={busy !== null}
        onKeyDown={move}
      >
        {options.map(({ value, icon, label, hint }) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={value === now}
            tabIndex={value === now ? 0 : -1}
            data-autofocus={value === now || undefined}
            onClick={() => value !== now && void act(value)}
          >
            <Icon name={icon} />
            <span>
              <strong>{label}</strong>
              <small>{hint}</small>
            </span>
            {busy === value ? (
              <Spinner />
            ) : (
              value === now && <Icon name="check" />
            )}
          </button>
        ))}
      </div>
      {shared.url && (
        <p>
          {shared.current
            ? t(
                "The link shows the chat up to its last message. New messages, your files and account stay private.",
                "По ссылке виден чат до последнего сообщения. Новые сообщения, ваши файлы и аккаунт останутся закрытыми.",
              )
            : t(
                "The chat has new messages. They are not visible by the link yet.",
                "В чате есть новые сообщения. По ссылке их пока не видно.",
              )}
        </p>
      )}
      {link && (
        <div className="gx-share-link" key={now}>
          <input
            readOnly
            value={link}
            aria-label={
              shared.url
                ? t("Public link", "Публичная ссылка")
                : t("Link for your account", "Ссылка для вашего аккаунта")
            }
            onFocus={(event) => event.target.select()}
          />
          <CopyButton
            label={t("Copy link", "Скопировать ссылку")}
            value={() => link}
          />
        </div>
      )}
      {shared.url && !shared.current && (
        <Button
          tone="primary"
          busy={busy === "refresh"}
          onClick={() => void act("refresh")}
        >
          {t("Add new messages", "Добавить новые")}
        </Button>
      )}
    </div>
  );
}
