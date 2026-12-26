import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Deck } from "@genyxo/contracts/slides-core";
import { usePreferences } from "./preferences-context";
import { SlideView } from "./SlideView";
import { IconButton } from "./ui";

const forward = /^(?:ArrowRight|ArrowDown|PageDown| |Enter)$/;
const back = /^(?:ArrowLeft|ArrowUp|PageUp|Backspace)$/;

export function SlideShow({
  deck,
  start,
  onEnd,
}: {
  deck: Deck;
  start: number;
  onEnd: (at: number) => void;
}) {
  const { t } = usePreferences();
  const host = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(start);
  const [idle, setIdle] = useState(false);
  const [notes, setNotes] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const last = deck.slides.length - 1;
  const slide = deck.slides[at];
  const go = (next: number) => setAt(Math.max(0, Math.min(last, next)));
  const wake = () => {
    clearTimeout(timer.current);
    setIdle(false);
    timer.current = setTimeout(() => setIdle(true), 2200);
  };
  const latest = useRef({ go, at, onEnd });
  useEffect(() => {
    latest.current = { go, at, onEnd };
  });

  useEffect(() => {
    const root = host.current;
    const before = document.activeElement;
    const end = () => latest.current.onEnd(latest.current.at);
    let entered = false;
    root?.focus();
    root?.requestFullscreen().then(
      () => (entered = true),
      () => {},
    );
    const left = () => {
      if (entered && !document.fullscreenElement) end();
    };
    const press = (event: KeyboardEvent) => {
      const { go: turn, at: now } = latest.current;
      const button =
        event.target instanceof Element && event.target.closest("button");
      if (button && (event.key === " " || event.key === "Enter")) return;
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key === "Escape") end();
      else if (forward.test(event.key)) turn(now + 1);
      else if (back.test(event.key)) turn(now - 1);
      else if (event.key === "Home") turn(0);
      else if (event.key === "End") turn(Infinity);
      else if (event.code === "KeyN") setNotes((value) => !value);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    timer.current = setTimeout(() => setIdle(true), 2200);
    document.addEventListener("fullscreenchange", left);
    window.addEventListener("keydown", press, true);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("fullscreenchange", left);
      window.removeEventListener("keydown", press, true);
      if (document.fullscreenElement) void document.exitFullscreen();
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);

  if (!slide) return null;
  return createPortal(
    <div
      ref={host}
      className="gx-show"
      role="dialog"
      aria-modal="true"
      aria-label={t("Slide show", "Показ слайдов")}
      tabIndex={-1}
      data-idle={idle || undefined}
      onPointerMove={wake}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("footer"))
          return;
        go(at + 1);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        go(at - 1);
      }}
    >
      <div key={at} className="gx-show-slide">
        <SlideView slide={slide} number={at + 1} style={deck.style} />
      </div>
      {notes && slide.notes && <aside>{slide.notes}</aside>}
      <footer>
        <IconButton
          icon="back"
          label={t("Previous slide", "Предыдущий слайд")}
          disabled={at === 0}
          onClick={() => go(at - 1)}
        />
        <span role="status">
          {at + 1} / {last + 1}
        </span>
        <IconButton
          icon="forward"
          label={t("Next slide", "Следующий слайд")}
          disabled={at === last}
          onClick={() => go(at + 1)}
        />
        {slide.notes && (
          <IconButton
            icon="note"
            label={t("Notes (N)", "Заметки (N)")}
            aria-pressed={notes}
            onClick={() => setNotes(!notes)}
          />
        )}
        <IconButton
          icon="close"
          label={t("End the show (Esc)", "Закончить показ (Esc)")}
          onClick={() => onEnd(at)}
        />
      </footer>
    </div>,
    document.body,
  );
}
