"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useLanguage } from "@/shared/i18n";
import styles from "./SelectionMenu.module.css";

type View = "main" | "translate" | "rewrite" | "ask" | "custom";
type Snapshot = { text: string; range: Range; bubble: HTMLElement; editable: boolean; touch: boolean };
type Item = { id: string; label: string; icon: ReactNode; run: () => void; submenu?: boolean; primary?: boolean };

const ANSWER_TEXT = ".bot-message .bot-message-text";
const MAX_QUOTE = 4000;
const LANGUAGES = ["en", "uk", "de", "es", "fr", "pl", "it", "pt", "ru", "zh", "ja", "ko", "tr", "ar"];

const svg = (d: string) => (
  <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true">
    <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const ICONS = {
  explain: svg("M10 2.75a5.25 5.25 0 0 0-3.2 9.42c.5.38.8.96.8 1.6v.48h4.8v-.48c0-.64.3-1.22.8-1.6A5.25 5.25 0 0 0 10 2.75Z M7.9 17.25h4.2"),
  simpler: svg("M4 6h12 M4 10h8 M4 14h5"),
  more: svg("M4 5h12 M4 9h12 M4 13h12 M4 17h7"),
  translate: svg("M3 5h8 M7 3v2 M9.5 5c-.6 3-2.6 5.4-5.5 6.8 M5.5 7.5c1 1.8 2.6 3.2 4.5 4 M10.5 17l3.25-7.5L17 17 M11.6 14.5h4.3"),
  check: svg("M10 2.75 16 5v4.5c0 3.7-2.5 6.6-6 7.75-3.5-1.15-6-4.05-6-7.75V5Z M7.2 10.2l2 2 3.8-4"),
  rewrite: svg("M13.5 3.5l3 3L8 15H5v-3Z M11.5 5.5l3 3"),
  ask: svg("M4 4.5h12v8.5H9l-3.5 3v-3H4Z M7.5 8.75h5"),
  chevron: (
    <svg className={styles.chevron} width="10" height="10" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  back: svg("M12 5 7 10l5 5"),
  send: (
    <svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true">
      <path d="M10 16V4.5 M5 9l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
};

const isTyping = (element: Element | null) => Boolean(element?.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']"));

/** The selection, when it lies inside one finished answer. */
function readSelection(touch: boolean): Snapshot | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const host = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest(ANSWER_TEXT) || null;
  const start = host(range.startContainer);
  if (!start || start !== host(range.endContainer)) return null;
  const bubble = start.closest<HTMLElement>(".bot-message");
  if (!bubble || bubble.classList.contains("streaming")) return null;
  const text = selection.toString().replace(/​/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length < 2) return null;
  return { text: text.slice(0, MAX_QUOTE), range: range.cloneRange(), bubble, editable: Boolean(bubble.dataset.messageId), touch };
}

function setQuoteHighlight(range: Range | null) {
  const registry = typeof CSS !== "undefined" && "highlights" in CSS ? (CSS as unknown as { highlights: Map<string, unknown> }).highlights : null;
  const Highlight = (window as unknown as { Highlight?: new (range: Range) => unknown }).Highlight;
  if (!registry || !Highlight) return;
  if (range) registry.set("gx-quote", new Highlight(range));
  else registry.delete("gx-quote");
}

/**
 * Select part of an answer and a glass toolbar appears above it: explain,
 * simplify, expand, translate or check that part, rewrite it in place, or
 * ask your own question. Questions go out with the selection quoted.
 * Keyboard: Tab moves into the toolbar, arrows move along it, Enter acts,
 * Escape steps back and then closes.
 */
export function SelectionMenu() {
  const { t, lang } = useLanguage();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [view, setView] = useState<View>("main");
  const [place, setPlace] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const [active, setActive] = useState(0);
  const [draft, setDraft] = useState("");
  const [announcement, setAnnouncement] = useState("");
  const menu = useRef<HTMLDivElement>(null);
  const pointer = useRef("mouse");
  const snapRef = useRef<Snapshot | null>(null);
  const viewRef = useRef<View>("main");
  const [returnTo, setReturnTo] = useState<string | null>(null);

  // Synced before the menu is measured and placed (the layout effect below).
  useLayoutEffect(() => {
    snapRef.current = snap;
    viewRef.current = view;
  }, [snap, view]);

  const close = useCallback((collapse = false) => {
    setSnap(null);
    setView("main");
    setDraft("");
    setPlace(null);
    setQuoteHighlight(null);
    if (collapse) document.getSelection()?.removeAllRanges();
  }, []);

  const open = useCallback((next: Snapshot) => {
    const current = snapRef.current;
    if (current && current.text === next.text && current.bubble === next.bubble) return;
    setSnap(next);
    setView("main");
    setActive(0);
    setDraft("");
    setAnnouncement(t("chat.selection.announce", "Actions for the selected text. Press Tab to use them."));
  }, [t]);

  // Where the selection ends (mouse, touch or keyboard), the toolbar appears.
  useEffect(() => {
    let timer = 0;
    const check = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (viewRef.current !== "main" || menu.current?.contains(document.activeElement)) return;
        const next = readSelection(pointer.current === "touch");
        if (next) open(next);
        else if (snapRef.current) close();
      }, 30);
    };
    const onPointerDown = (event: PointerEvent) => {
      pointer.current = event.pointerType || "mouse";
      if (snapRef.current && !menu.current?.contains(event.target as Node) && viewRef.current !== "main") close();
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) check();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.shiftKey || /^(Arrow|Home|End|PageUp|PageDown)/.test(event.key) || (event.key === "a" && (event.ctrlKey || event.metaKey))) {
        if (!isTyping(document.activeElement)) {
          pointer.current = "keyboard";
          check();
        }
      }
    };
    const onSelectionChange = () => {
      if (snapRef.current && viewRef.current === "main" && !menu.current?.contains(document.activeElement) && !readSelection(false)) {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          if (viewRef.current === "main" && !menu.current?.contains(document.activeElement) && !readSelection(false)) close();
        }, 120);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("pointerup", onPointerUp, true);
    document.addEventListener("keyup", onKeyUp, true);
    document.addEventListener("selectionchange", onSelectionChange);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("pointerup", onPointerUp, true);
      document.removeEventListener("keyup", onKeyUp, true);
      document.removeEventListener("selectionchange", onSelectionChange);
    };
  }, [open, close]);

  // Tab from the selected text moves into the toolbar; Escape closes it.
  useEffect(() => {
    if (!snap) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (menu.current?.contains(document.activeElement)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close(true);
      } else if (event.key === "Tab" && !event.shiftKey && !isTyping(document.activeElement) && viewRef.current === "main") {
        event.preventDefault();
        menu.current?.querySelector<HTMLElement>("[data-item][tabindex='0']")?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [snap, close]);

  // Placed above the selection (below it on touch, where the system menu is), inside the window.
  const position = useCallback(() => {
    const current = snapRef.current;
    const element = menu.current;
    if (!current || !element) return;
    if (!current.range.startContainer.isConnected) return close();
    const rects = [...current.range.getClientRects()].filter((rect) => rect.width || rect.height);
    if (!rects.length) return close();
    const chat = document.getElementById("chatBox")?.getBoundingClientRect();
    const top = Math.max(8, chat?.top ?? 0);
    const bottom = Math.min(window.innerHeight - 8, chat?.bottom ?? window.innerHeight);
    const first = rects[0];
    const last = rects[rects.length - 1];
    if (last.bottom < top || first.top > bottom) {
      setPlace(null);
      return;
    }
    const size = element.getBoundingClientRect();
    const gap = 10;
    let below = current.touch || first.top - size.height - gap < top;
    let y = below ? last.bottom + gap : first.top - size.height - gap;
    if (below && y + size.height > window.innerHeight - 8 && first.top - size.height - gap >= 8) {
      below = false;
      y = first.top - size.height - gap;
    }
    // Centred on the whole selection (a line's first fragment can be tiny).
    const bounds = current.range.getBoundingClientRect();
    const center = bounds.left + bounds.width / 2;
    const x = Math.min(Math.max(8, center - size.width / 2), window.innerWidth - size.width - 8);
    setPlace({ x: Math.round(x), y: Math.round(Math.max(8, y)), below });
  }, [close]);

  useLayoutEffect(() => {
    if (snap) position();
  }, [snap, view, draft, position]);
  useEffect(() => {
    if (!snap) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [snap, position]);

  // Typing a question moves focus away from the text: the selection stays visible as a highlight.
  useEffect(() => {
    setQuoteHighlight(snap && view !== "main" ? snap.range : null);
  }, [snap, view]);
  useEffect(() => () => setQuoteHighlight(null), []);

  const ask = useCallback(
    (question: string) => {
      if (!snap || !question.trim()) return;
      document.dispatchEvent(new CustomEvent("genyxo:ask-about", { detail: { quote: snap.text, question: question.trim() } }));
      close(true);
    },
    [snap, close],
  );
  const revise = useCallback(
    (instruction: string, label: string) => {
      if (!snap) return;
      document.dispatchEvent(new CustomEvent("genyxo:revise-answer", { detail: { element: snap.bubble, selection: snap.text, instruction, label, range: snap.range } }));
      close(true);
    },
    [snap, close],
  );
  const goTo = (next: View, from?: string) => {
    setReturnTo(from ?? null);
    setView(next);
  };
  const back = () => {
    setView("main");
    setDraft("");
    const id = returnTo;
    requestAnimationFrame(() => menu.current?.querySelector<HTMLElement>(id ? `[data-item="${id}"]` : "[data-item][tabindex='0']")?.focus());
  };

  const languageName = useMemo(() => {
    const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames([lang], { type: "language" }) : null;
    return (code: string) => {
      const name = names?.of(code) || code;
      return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
    };
  }, [lang]);
  const languages = useMemo(() => [...new Set([lang.split("-")[0], ...LANGUAGES])], [lang]);

  const mainItems: Item[] = [
    { id: "explain", label: t("chat.selection.explain", "Explain"), icon: ICONS.explain, run: () => ask(t("chat.selection.prompt_explain", "Explain this.")) },
    { id: "simpler", label: t("chat.selection.simpler", "Simpler"), icon: ICONS.simpler, run: () => ask(t("chat.selection.prompt_simpler", "Explain this in simpler words.")) },
    { id: "more", label: t("chat.selection.more", "Tell me more"), icon: ICONS.more, run: () => ask(t("chat.selection.prompt_more", "Tell me more about this.")) },
    { id: "translate", label: t("chat.selection.translate", "Translate"), icon: ICONS.translate, submenu: true, run: () => goTo("translate", "translate") },
    { id: "check", label: t("chat.selection.check", "Check it"), icon: ICONS.check, run: () => ask(t("chat.selection.prompt_check", "Is this accurate? Check it and cite reliable sources.")) },
    ...(snap?.editable ? [{ id: "rewrite", label: t("chat.selection.rewrite", "Rewrite"), icon: ICONS.rewrite, submenu: true, run: () => goTo("rewrite", "rewrite") }] : []),
    { id: "ask", label: t("chat.selection.ask", "Ask…"), icon: ICONS.ask, primary: true, run: () => goTo("ask", "ask") },
  ];
  const rewriteItems: Item[] = [
    { id: "shorter", label: t("chat.selection.rewrite_shorter", "Shorter"), icon: null, run: () => revise("Make it shorter and tighter. Keep the meaning and every important fact.", t("chat.selection.rewrite_shorter", "Shorter")) },
    { id: "plainer", label: t("chat.selection.rewrite_simpler", "Simpler words"), icon: null, run: () => revise("Rewrite it in simpler, everyday words for someone new to the topic.", t("chat.selection.rewrite_simpler", "Simpler words")) },
    { id: "longer", label: t("chat.selection.rewrite_longer", "More detailed"), icon: null, run: () => revise("Expand it with more detail and, if it helps, a short example.", t("chat.selection.rewrite_longer", "More detailed")) },
    { id: "formal", label: t("chat.selection.rewrite_formal", "More formal"), icon: null, run: () => revise("Make the tone more formal and professional.", t("chat.selection.rewrite_formal", "More formal")) },
    { id: "friendly", label: t("chat.selection.rewrite_friendly", "Friendlier"), icon: null, run: () => revise("Make the tone warmer and more conversational.", t("chat.selection.rewrite_friendly", "Friendlier")) },
    { id: "fix", label: t("chat.selection.rewrite_fix", "Fix mistakes"), icon: null, run: () => revise("Fix grammar, spelling, and any factual or logical mistakes.", t("chat.selection.rewrite_fix", "Fix mistakes")) },
    { id: "custom", label: t("chat.selection.rewrite_custom", "Your instruction…"), icon: null, run: () => goTo("custom", "rewrite") },
  ];
  const translateItems: Item[] = languages.map((code) => ({
    id: `lang-${code}`,
    label: languageName(code),
    icon: null,
    run: () => ask(t("chat.selection.prompt_translate", "Translate this into {language}.").replace("{language}", languageName(code))),
  }));
  const items = view === "main" ? mainItems : view === "rewrite" ? rewriteItems : view === "translate" ? translateItems : [];

  // A submenu opens with its first choice focused.
  useEffect(() => {
    if (view === "rewrite" || view === "translate") requestAnimationFrame(() => menu.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus());
    if (view === "ask" || view === "custom") requestAnimationFrame(() => menu.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus());
  }, [view]);

  /** Arrow keys move along the toolbar (or down a submenu), letters jump, Escape steps back. */
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const buttons = [...(menu.current?.querySelectorAll<HTMLElement>("[data-item]") || [])];
    const index = buttons.indexOf(document.activeElement as HTMLElement);
    const vertical = view === "rewrite" || view === "translate";
    const move = (to: number) => {
      event.preventDefault();
      const next = (to + buttons.length) % buttons.length;
      if (view === "main") setActive(next);
      buttons[next]?.focus();
    };
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (view === "main") close(true);
      else back();
    } else if (index < 0) return;
    else if (event.key === (vertical ? "ArrowDown" : "ArrowRight")) move(index + 1);
    else if (event.key === (vertical ? "ArrowUp" : "ArrowLeft")) {
      if (vertical && index === 0) return move(buttons.length - 1);
      move(index - 1);
    } else if (vertical && event.key === "ArrowLeft") {
      event.preventDefault();
      back();
    } else if (event.key === "Home") move(0);
    else if (event.key === "End") move(buttons.length - 1);
    else if (!vertical && event.key === "ArrowDown" && items[index]?.submenu) {
      event.preventDefault();
      items[index].run();
    } else if (event.key.length === 1 && /\p{L}/u.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const letter = event.key.toLocaleLowerCase(lang);
      const order = [...items.slice(index + 1), ...items.slice(0, index + 1)];
      const match = order.find((item) => item.label.toLocaleLowerCase(lang).startsWith(letter));
      if (match) move(items.indexOf(match));
    }
  };

  if (!snap) return <span className={styles.live} role="status" aria-live="polite">{announcement}</span>;

  const submit = () => (view === "ask" ? ask(draft) : revise(draft.trim(), draft.trim()));
  const quotePreview = snap.text.replace(/\s+/g, " ");

  return (
    <>
      <span className={styles.live} role="status" aria-live="polite">{announcement}</span>
      <div
        ref={menu}
        className={styles.menu}
        data-view={view}
        data-below={place?.below || undefined}
        style={{ left: place?.x ?? -9999, top: place?.y ?? -9999, visibility: place ? "visible" : "hidden" }}
        onKeyDown={onKeyDown}
        // Clicks on the toolbar keep the text selected.
        onPointerDown={(event) => {
          if (!(event.target as Element).closest("textarea")) event.preventDefault();
        }}
        onBlur={(event) => {
          if (view === "main" && !menu.current?.contains(event.relatedTarget as Node) && event.relatedTarget) close();
        }}
      >
        {view === "main" && (
          <div className={styles.toolbar} role="toolbar" aria-label={t("chat.selection.label", "Selected text")} aria-orientation="horizontal">
            {mainItems.map((item, index) => (
              <button
                key={item.id}
                type="button"
                data-item={item.id}
                tabIndex={index === active ? 0 : -1}
                className={`${styles.item}${item.primary ? ` ${styles.primary}` : ""}`}
                aria-haspopup={item.submenu ? "menu" : undefined}
                aria-label={item.label}
                title={item.label}
                onFocus={() => setActive(index)}
                onClick={item.run}
              >
                {item.icon}
                <span className={styles.label}>{item.label}</span>
                {item.submenu && ICONS.chevron}
              </button>
            ))}
          </div>
        )}

        {(view === "translate" || view === "rewrite") && (
          <div className={styles.panel}>
            <button type="button" className={styles.back} onClick={back} aria-label={t("chat.selection.back", "Back")}>
              {ICONS.back}
              <span>{view === "translate" ? t("chat.selection.translate_into", "Translate into") : t("chat.selection.rewrite_part", "Rewrite this part")}</span>
            </button>
            <div className={styles.list} role="menu" aria-label={view === "translate" ? t("chat.selection.translate_into", "Translate into") : t("chat.selection.rewrite_part", "Rewrite this part")} data-columns={view === "translate" || undefined}>
              {items.map((item, index) => (
                <button key={item.id} type="button" role="menuitem" data-item={item.id} tabIndex={index === 0 ? 0 : -1} className={styles.option} onClick={item.run}>
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {(view === "ask" || view === "custom") && (
          <form
            className={styles.ask}
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className={styles.quote}>
              <button type="button" className={styles.backIcon} onClick={back} aria-label={t("chat.selection.back", "Back")} title={t("chat.selection.back", "Back")}>
                {ICONS.back}
              </button>
              <span className={styles.quoteText} title={snap.text}>
                {view === "custom" ? t("chat.selection.rewrite_part", "Rewrite this part") + ": " : ""}“{quotePreview}”
              </span>
            </div>
            <div className={styles.field}>
              <textarea
                rows={1}
                value={draft}
                maxLength={view === "custom" ? 500 : 4000}
                placeholder={view === "ask" ? t("chat.selection.ask_placeholder", "Ask about this…") : t("chat.selection.custom_placeholder", "How should it change?")}
                aria-label={view === "ask" ? t("chat.selection.ask_placeholder", "Ask about this…") : t("chat.selection.custom_placeholder", "How should it change?")}
                onChange={(event) => {
                  setDraft(event.target.value);
                  event.target.style.height = "auto";
                  event.target.style.height = `${Math.min(event.target.scrollHeight, 120)}px`;
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    submit();
                  }
                }}
              />
              <button type="submit" className={styles.send} disabled={!draft.trim()} aria-label={view === "ask" ? t("chat.selection.send", "Send") : t("chat.selection.apply", "Rewrite")} title={view === "ask" ? t("chat.selection.send", "Send") : t("chat.selection.apply", "Rewrite")}>
                {ICONS.send}
              </button>
            </div>
            <p className={styles.hint}>{t("chat.selection.hint", "Enter to send · Shift+Enter for a new line · Esc to go back")}</p>
          </form>
        )}
      </div>
    </>
  );
}
