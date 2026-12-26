import { useState } from "react";
import { api } from "./api";
import { useChat, useWorkspace } from "./app-context";
import { contextOf, contextShare } from "./context-usage";
import { usePreferences } from "./preferences-context";
import { Button, Popover, useFeedback } from "./ui";

const RADIUS = 6.5;
const LENGTH = 2 * Math.PI * RADIUS;

export function ContextMeter({ chatKey }: { chatKey: string }) {
  const { t, locale } = usePreferences();
  const { chats, models, model } = useWorkspace();
  const { report, notify } = useFeedback();
  const chat = useChat(chatKey);
  const [busy, setBusy] = useState(false);
  if (!chat?.messages.length) return null;
  const chosen = models?.items.find((item) => item.id === model);
  const { usage, exact } = contextOf(chat, chosen?.contextTokens ?? null);
  const share = contextShare(usage);
  const percent = Math.round(share * 100);
  const number = (value: number) => Math.round(value).toLocaleString(locale);
  const parts = [
    ["messages", t("Messages", "Сообщения"), usage.parts.messages],
    ["files", t("Files", "Файлы"), usage.parts.files],
    ["project", t("Project", "Проект"), usage.parts.project],
    [
      "summary",
      t("Summary of the start", "Краткое начало"),
      usage.parts.summary,
    ],
  ] as const;
  const whole = Math.max(usage.limit, usage.used);
  const id = chat.conversationId;
  const short = chat.messages.length < 3;
  async function compact() {
    if (!id || busy) return;
    setBusy(true);
    try {
      const next = await api.compact(id);
      if (next) chats.measure(id, next);
      if (!next?.compacted)
        notify(t("There is nothing to compact yet", "Сжимать пока нечего"));
    } catch (error) {
      report(error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Popover
      className="gx-icon-button gx-meter"
      popupClassName="gx-meter-menu"
      role="dialog"
      label={t(
        `Context: ${percent}% full`,
        `Контекст: заполнен на ${percent}%`,
      )}
      trigger={
        <svg
          viewBox="0 0 18 18"
          aria-hidden="true"
          data-state={share >= 0.9 ? "full" : share >= 0.7 ? "high" : "calm"}
          data-busy={busy}
        >
          <circle cx="9" cy="9" r={RADIUS} />
          <circle
            cx="9"
            cy="9"
            r={RADIUS}
            strokeDasharray={LENGTH}
            style={{ strokeDashoffset: LENGTH * (1 - share) }}
          />
        </svg>
      }
    >
      {() => (
        <>
          <p className="gx-meter-total">
            <strong>{percent}%</strong>
            <span>
              {exact ? "" : "≈ "}
              {number(usage.used)} / {number(usage.limit)}
            </span>
          </p>
          <div className="gx-meter-bar" aria-hidden="true">
            {parts.map(([name, , value]) => (
              <i
                key={name}
                data-part={name}
                style={{ width: `${(value / whole) * 100}%` }}
              />
            ))}
          </div>
          <dl>
            {parts
              .filter(([, , value]) => value > 0)
              .map(([name, title, value]) => (
                <div key={name}>
                  <dt data-part={name}>{title}</dt>
                  <dd>{number(value)}</dd>
                </div>
              ))}
            {usage.sent !== null && (
              <div>
                <dt>{t("Counted by the model", "Посчитала модель")}</dt>
                <dd>{number(usage.sent)}</dd>
              </div>
            )}
          </dl>
          <p className="gx-meter-note">
            {t(
              "Near the limit the start of the chat is compacted by itself. The goal, decisions and files are kept.",
              "У предела начало чата сжимается само. Цель, решения и файлы сохраняются.",
            )}
          </p>
          <Button
            busy={busy}
            disabled={!id || short || Boolean(chat.active)}
            onClick={() => void compact()}
          >
            {t("Compact now", "Сжать сейчас")}
          </Button>
        </>
      )}
    </Popover>
  );
}
