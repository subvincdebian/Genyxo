import { useEffect, useState, type RefObject } from "react";
import type { Chat } from "./chat-state";
import { usePreferences } from "./preferences-context";

const reach = 96;

function chapterAt(scroller: HTMLElement, ids: readonly number[]) {
  const rows = [
    ...scroller.querySelectorAll<HTMLElement>("[data-message]"),
  ].map((row) => ({ id: Number(row.dataset.message), row }));
  const first = rows.find(({ id }) => id > 0)?.id ?? Infinity;
  const { top, bottom } = scroller.getBoundingClientRect();
  const ended =
    scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 4;
  const line = ended ? bottom : top + reach;
  let found: number | null = null;
  for (const id of ids) {
    const row = rows.find((item) => item.id === id)?.row;
    const passed = row ? row.getBoundingClientRect().top <= line : id < first;
    if (passed) found = id;
  }
  return found;
}

export function ChapterRail({
  chat,
  scroller,
  onGo,
  onOlder,
}: {
  chat: Chat;
  scroller: RefObject<HTMLDivElement | null>;
  onGo: (messageId: number | null) => void;
  onOlder: () => void;
}) {
  const { t } = usePreferences();
  const { messages } = chat;
  const { chapters } = chat.marks;
  const [current, setCurrent] = useState<number | null>(null);
  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const ids = chapters
      .map((chapter) => chapter.messageId)
      .sort((left, right) => left - right);
    let frame = 0;
    const look = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        setCurrent(chapterAt(element, ids));
      });
    };
    look();
    element.addEventListener("scroll", look, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      element.removeEventListener("scroll", look);
    };
  }, [chapters, messages, scroller]);
  if (!chapters.length) return null;
  const items = [
    { id: null, title: t("Start of the chat", "Начало чата") },
    ...chapters.map(({ messageId, title }) => ({ id: messageId, title })),
  ];
  return (
    <nav className="gx-rail" aria-label={t("Chapters", "Главы")}>
      <div className="gx-rail-marks" aria-hidden="true">
        {items.map(({ id }) => (
          <i key={id ?? "start"} data-current={id === current || undefined} />
        ))}
      </div>
      <div className="gx-rail-card">
        {items.map(({ id, title }) => (
          <div key={id ?? "start"}>
            <button
              type="button"
              aria-current={id === current || undefined}
              onClick={(event) => {
                if (event.detail) event.currentTarget.blur();
                onGo(id);
              }}
            >
              <i aria-hidden="true" />
              <span>{title}</span>
            </button>
            {id === null && chat.hasMore && (
              <button type="button" className="gx-rail-older" onClick={onOlder}>
                {t("Show earlier messages", "Показать более ранние")}
              </button>
            )}
          </div>
        ))}
      </div>
    </nav>
  );
}
