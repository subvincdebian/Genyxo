"use client";
import { useEffect, useState } from "react";
import { useLanguage } from "@/shared/i18n";
import { MediaCard, readMediaCard } from "./MediaCard";

type Status = "pending" | "running" | "done" | "cancelled" | "failed";
type Action = Readonly<{
  status: Status;
  title: string;
  fields: readonly Readonly<{ label: string; value: string }>[];
  body: string;
  summary: string;
  url: string;
  error: string;
  media: ReturnType<typeof readMediaCard>;
}>;

const STATUSES: readonly Status[] = ["pending", "running", "done", "cancelled", "failed"];
const isRow = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value : "");

function readAction(value: unknown): Action {
  if (!isRow(value) || !isRow(value.preview)) throw new Error("invalid");
  const { preview } = value;
  const result = isRow(value.result) ? value.result : {};
  const data = isRow(result.data) ? result.data : {};
  const url = text(result.url);
  return {
    status: STATUSES.find((status) => status === value.status) ?? "failed",
    title: text(preview.title),
    fields: (Array.isArray(preview.fields) ? preview.fields : []).filter(isRow).map((field) => ({ label: text(field.label), value: text(field.value) })),
    body: text(preview.body),
    summary: text(result.summary),
    url: /^https:\/\//i.test(url) ? url : "",
    error: text(result.error),
    media: isRow(data.media) ? readMediaCard(data.media) : null,
  };
}

async function request(id: string, step = ""): Promise<Action> {
  let token: string | null = null;
  try {
    token = localStorage.getItem("authToken");
  } catch {
    token = null;
  }
  const response = await fetch(`/api/integrations/actions/${id}${step && `/${step}`}`, {
    method: step ? "POST" : "GET",
    credentials: "same-origin",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) throw new Error(String(response.status));
  return readAction(await response.json());
}

export function PluginActionCard({ id, plugin }: { id: string; plugin: string }) {
  const { t } = useLanguage();
  const [action, setAction] = useState<Action | null>(null);
  const [busy, setBusy] = useState<"" | "confirm" | "cancel">("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    request(id).then(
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
      setAction(await request(id, step));
    } catch {
      setAction(await request(id).catch(() => action));
      setFailed(true);
    } finally {
      setBusy("");
    }
  };

  if (!action)
    return (
      <div className="gx-action-card is-loading" role="status">
        {failed ? t("chat.action.missing", "This request is no longer available") : t("chat.action.loading", "Loading the request…")}
      </div>
    );

  const badges: Readonly<Record<Status, string>> = {
    pending: t("chat.action.pending", "Needs your OK"),
    running: t("chat.action.running", "In progress"),
    done: t("chat.action.done", "Done"),
    cancelled: t("chat.action.cancelled", "Cancelled"),
    failed: t("chat.action.failed", "Did not work"),
  };
  const status = busy === "confirm" ? "running" : action.status;
  const note = failed ? t("chat.action.retry", "Could not reach the server. Try again.") : action.error || (action.status === "done" ? action.summary : "");
  return (
    <>
      <section className="gx-action-card" data-status={status} aria-label={`${plugin}: ${action.title}`}>
        <header className="gx-action-head">
          <span className="gx-action-mark" aria-hidden="true">{plugin.charAt(0).toUpperCase()}</span>
          <span className="gx-action-heading">
            <strong>{action.title}</strong>
            <small>{plugin}</small>
          </span>
          <span className="gx-action-badge" role="status">{badges[status]}</span>
        </header>
        {action.fields.length > 0 && (
          <dl className="gx-action-fields">
            {action.fields.map((field, index) => (
              <div key={index}>
                <dt>{field.label}</dt>
                <dd>{field.value}</dd>
              </div>
            ))}
          </dl>
        )}
        {action.body && <pre className="gx-action-body" tabIndex={0}>{action.body}</pre>}
        {(note || action.url || status === "pending" || busy) && (
          <footer className="gx-action-foot">
            <p className="gx-action-result">
              {note}
              {action.url && <> <a href={action.url} target="_blank" rel="noopener noreferrer">{t("chat.action.open", "Open")}</a></>}
            </p>
            {(action.status === "pending" || busy) && (
              <div className="gx-action-buttons">
                <button type="button" disabled={Boolean(busy)} onClick={() => void decide("cancel")}>{t("chat.action.cancel", "Cancel")}</button>
                <button type="button" className="gx-action-confirm" disabled={Boolean(busy)} onClick={() => void decide("confirm")}>{t("chat.action.confirm", "Confirm")}</button>
              </div>
            )}
          </footer>
        )}
      </section>
      {action.media && <MediaCard media={action.media} />}
    </>
  );
}
