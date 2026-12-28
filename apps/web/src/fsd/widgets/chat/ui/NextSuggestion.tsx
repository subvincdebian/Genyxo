"use client";
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "@/shared/i18n";

export function NextSuggestion({ suggestions, hidden, onUse }: { suggestions: readonly string[]; hidden: boolean; onUse: (text: string) => void }) {
  const { t } = useLanguage();
  const [index, setIndex] = useState(0);
  const text = suggestions[index % Math.max(1, suggestions.length)];
  const shown = Boolean(text) && !hidden;
  const live = useRef({ text, count: suggestions.length, shown, onUse });
  useEffect(() => {
    live.current = { text, count: suggestions.length, shown, onUse };
  });
  useEffect(() => {
    const field = document.getElementById("userInput");
    if (!field) return;
    field.classList.toggle("has-next", shown);
    if (shown) field.setAttribute("aria-describedby", "gxNextSuggestion");
    else field.removeAttribute("aria-describedby");
  }, [shown]);
  useEffect(() => {
    const field = document.getElementById("userInput");
    const key = (event: KeyboardEvent) => {
      const now = live.current;
      if (!now.shown || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || document.querySelector(".gx-cp")) return;
      if (event.key === "Tab" && !event.shiftKey) {
        event.preventDefault();
        now.onUse(now.text);
      } else if (event.key === "ArrowDown" && now.count > 1) {
        event.preventDefault();
        setIndex((value) => (value + 1) % now.count);
      }
    };
    field?.addEventListener("keydown", key);
    return () => field?.removeEventListener("keydown", key);
  }, []);
  return (
    <div className="gx-next-ghost" hidden={!shown}>
      <span key={text} className="gx-next-text is-new" id="gxNextSuggestion">
        {text}
      </span>
      <span className="gx-next-count" aria-hidden="true">
        {suggestions.length > 1 ? `${(index % suggestions.length) + 1}/${suggestions.length}` : ""}
      </span>
      <button
        type="button"
        className="gx-next-key"
        tabIndex={-1}
        aria-label={t("chat.next.use", "Use suggestion: {text}").replace("{text}", text ?? "")}
        title={suggestions.length > 1 ? t("chat.next.hint_more", "Tab to use · ↓ for another") : t("chat.next.hint", "Tab to use")}
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => onUse(text)}
      >
        <kbd>Tab</kbd>
      </button>
    </div>
  );
}
