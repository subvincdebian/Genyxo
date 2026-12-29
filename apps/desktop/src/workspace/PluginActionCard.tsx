import { useEffect, useState } from "react";
import { api } from "./api";
import type { PluginAction, PluginActionStatus } from "./plugin-action";
import { PluginLogo } from "./PluginLogo";
import { usePreferences } from "./preferences-context";

export function PluginActionCard({
  id,
  plugin,
  name,
}: {
  id: string;
  plugin: string;
  name: string;
}) {
  const { t } = usePreferences();
  const [action, setAction] = useState<PluginAction | null>(null);
  const [busy, setBusy] = useState<"confirm" | "cancel" | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    api.pluginAction(id, "status").then(
      (next) => current && setAction(next),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [id]);

  const decide = async (step: "confirm" | "cancel") => {
    setBusy(step);
    setFailed(false);
    try {
      setAction(await api.pluginAction(id, step));
    } catch {
      setAction(await api.pluginAction(id, "status").catch(() => action));
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  if (!action)
    return (
      <div className="gx-ask-card is-loading" role="status">
        {failed
          ? t(
              "This request is no longer available",
              "Этот запрос больше недоступен",
            )
          : t("Loading the request…", "Загружаю запрос…")}
      </div>
    );

  const badges: Readonly<Record<PluginActionStatus, string>> = {
    pending: t("Needs your OK", "Нужно ваше согласие"),
    running: t("In progress", "Выполняется"),
    done: t("Done", "Готово"),
    cancelled: t("Cancelled", "Отменено"),
    failed: t("Did not work", "Не получилось"),
  };
  const status = busy === "confirm" ? "running" : action.status;
  const note = failed
    ? t(
        "Could not reach the server. Try again.",
        "Нет связи с сервером. Попробуйте ещё раз.",
      )
    : action.error || (action.status === "done" ? action.summary : "");
  return (
    <section
      className="gx-ask-card"
      data-status={status}
      aria-label={`${name}: ${action.title}`}
    >
      <header>
        <span className="gx-ask-mark" aria-hidden="true">
          <PluginLogo id={plugin} />
        </span>
        <span className="gx-ask-name">
          <strong>{action.title}</strong>
          <small>{name}</small>
        </span>
        <span className="gx-ask-badge" role="status">
          {badges[status]}
        </span>
      </header>
      {action.fields.length > 0 && (
        <dl>
          {action.fields.map((field, index) => (
            <div key={index}>
              <dt>{field.label}</dt>
              <dd>{field.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {action.body && <pre tabIndex={0}>{action.body}</pre>}
      {(note || action.url || action.status === "pending") && (
        <footer>
          <p>
            {note}
            {action.url && (
              <button
                type="button"
                className="gx-button is-plain"
                onClick={() => void api.openLink(action.url).catch(() => {})}
              >
                {t("Open", "Открыть")}
              </button>
            )}
          </p>
          {action.status === "pending" && (
            <>
              <button
                type="button"
                className="gx-button is-quiet"
                disabled={Boolean(busy)}
                onClick={() => void decide("cancel")}
              >
                {t("Cancel", "Отменить")}
              </button>
              <button
                type="button"
                className="gx-button is-primary"
                disabled={Boolean(busy)}
                onClick={() => void decide("confirm")}
              >
                {t("Confirm", "Подтвердить")}
              </button>
            </>
          )}
        </footer>
      )}
    </section>
  );
}
