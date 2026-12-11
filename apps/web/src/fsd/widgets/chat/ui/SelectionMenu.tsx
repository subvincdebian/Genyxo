"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useLanguage } from "@/shared/i18n";
import styles from "./SelectionMenu.module.css";

type View = "main" | "translate" | "ask";
type Mode = "ask" | "rewrite";
type Snapshot = { text: string; range: Range; bubble: HTMLElement; editable: boolean; touch: boolean; code: boolean };
type ItemId = "explain" | "more" | "simpler" | "translate" | "ask";
type Item = { id: ItemId; label: string; icon: ReactNode; submenu?: boolean; primary?: boolean };

const ANSWER_TEXT = ".bot-message .bot-message-text";
const MAX_QUOTE = 4000;
const LANGUAGES = ["en", "uk", "de", "es", "fr", "pl", "it", "pt", "ru", "zh", "ja", "ko", "tr", "ar"];
const EXIT_MS = 150;

/** Which actions fit the selection: a short phrase is explained, a passage simplified, code is not translated. */
export const SHOWN = {
  explain: (length: number) => length <= 200,
  more: (length: number) => length >= 10 && length <= 500,
  simpler: (length: number) => length >= 40,
  translate: (code: boolean) => !code,
};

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
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The selection, when it lies inside one finished answer. */
function readSelection(touch: boolean): Snapshot | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  const element = (node: Node | null) => (node instanceof Element ? node : node?.parentElement) || null;
  const host = (node: Node | null) => element(node)?.closest(ANSWER_TEXT) || null;
  const start = host(range.startContainer);
  if (!start || start !== host(range.endContainer)) return null;
  const bubble = start.closest<HTMLElement>(".bot-message");
  if (!bubble || bubble.classList.contains("streaming")) return null;
  const text = selection.toString().replace(/​/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (text.length < 2) return null;
  const inCode = (node: Node | null) => Boolean(element(node)?.closest("pre, code, .ai-code-block"));
  return {
    text: text.slice(0, MAX_QUOTE),
    range: range.cloneRange(),
    bubble,
    editable: Boolean(bubble.dataset.messageId),
    touch,
    code: inCode(range.startContainer) && inCode(range.endContainer),
  };
}

function setQuoteHighlight(range: Range | null) {
  const registry = typeof CSS !== "undefined" && "highlights" in CSS ? (CSS as unknown as { highlights: Map<string, unknown> }).highlights : null;
  const Highlight = typeof window !== "undefined" ? (window as unknown as { Highlight?: new (range: Range) => unknown }).Highlight : undefined;
  if (!registry || !Highlight) return;
  if (range) registry.set("gx-quote", new Highlight(range));
  else registry.delete("gx-quote");
}

/**
 * Select part of an answer and a glass toolbar appears above it, with only
 * the actions that fit what was selected: Explain a short phrase, Tell me
 * more about a sentence or two, make a passage Simpler, Translate (not code),
 * and Ask, where the question can also be a rewrite of that part.
 * Keyboard: Tab moves in, arrows move along, Enter acts, Escape steps back
 * and then closes.
 */
export function SelectionMenu() {
  const { t, lang } = useLanguage();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [view, setView] = useState<View>("main");
  const [mode, setMode] = useState<Mode>("ask");
  const [place, setPlace] = useState<{ x: number; y: number; below: boolean } | null>(null);
  const [active, setActive] = useState(0);
  const [draft, setDraft] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [glide, setGlide] = useState<{ x: number; width: number; shown: boolean }>({ x: 0, width: 0, shown: false });
  const [announcement, setAnnouncement] = useState("");
  const menu = useRef<HTMLDivElement>(null);
  const pointer = useRef("mouse");
  const snapRef = useRef<Snapshot | null>(null);
  const viewRef = useRef<View>("main");
  const morphFrom = useRef<DOMRect | null>(null);
  const exitTimer = useRef(0);

  // Synced before the menu is measured and placed (the layout effect below).
  useLayoutEffect(() => {
    snapRef.current = snap;
    viewRef.current = view;
  }, [snap, view]);

  const reset = useCallback(() => {
    setSnap(null);
    setView("main");
    setMode("ask");
    setDraft("");
    setPlace(null);
    setLeaving(false);
    setGlide((current) => ({ ...current, shown: false }));
    setQuoteHighlight(null);
  }, []);

  /** Closes with a short fade (none when motion is reduced). */
  const close = useCallback(
    (collapse = false) => {
      if (collapse) document.getSelection()?.removeAllRanges();
      setQuoteHighlight(null);
      window.clearTimeout(exitTimer.current);
      if (!snapRef.current || reducedMotion()) return reset();
      setLeaving(true);
      exitTimer.current = window.setTimeout(reset, EXIT_MS);
    },
    [reset],
  );

  const open = useCallback(
    (next: Snapshot) => {
      window.clearTimeout(exitTimer.current);
      setLeaving(false);
      const current = snapRef.current;
      if (current && current.text === next.text && current.bubble === next.bubble) return;
      setSnap(next);
      setView("main");
      setMode("ask");
      setActive(0);
      setDraft("");
      setAnnouncement(t("chat.selection.announce", "Actions for the selected text. Press Tab to use them."));
    },
    [t],
  );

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

  /**
   * Placed above the selection (below it on touch, where the system menu is),
   * inside the window. When the view changes, the panel morphs from its old
   * box to the new one.
   */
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
    const size = { width: element.offsetWidth, height: element.offsetHeight };
    const gap = 10;
    let below = current.touch || first.top - size.height - gap < top;
    let y = below ? last.bottom + gap : first.top - size.height - gap;
    if (below && y + size.height > window.innerHeight - 8 && first.top - size.height - gap >= 8) {
      below = false;
      y = first.top - size.height - gap;
    }
    // Centred on the whole selection (a line's first fragment can be tiny).
    const bounds = current.range.getBoundingClientRect();
    // Within the chat (never over the sidebar), or the window when the chat is narrower than the panel.
    const fitsChat = chat && chat.width >= size.width + 16;
    const minX = fitsChat ? chat.left + 8 : 8;
    const maxX = (fitsChat ? chat.right : window.innerWidth) - size.width - 8;
    const x = Math.round(Math.min(Math.max(minX, bounds.left + bounds.width / 2 - size.width / 2), maxX));
    y = Math.round(Math.max(8, y));
    const from = morphFrom.current;
    morphFrom.current = null;
    if (from && !reducedMotion())
      element.animate(
        [
          { width: `${from.width}px`, height: `${from.height}px`, transform: `translate(${from.left - x}px, ${from.top - y}px)` },
          { width: `${size.width}px`, height: `${size.height}px`, transform: "translate(0, 0)" },
        ],
        { duration: 340, easing: "cubic-bezier(0.32, 0.72, 0, 1)" },
      );
    setPlace({ x, y, below });
  }, [close]);

  useLayoutEffect(() => {
    if (snap) position();
  }, [snap, view, mode, position]);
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
    setQuoteHighlight(snap && view !== "main" && !leaving ? snap.range : null);
  }, [snap, view, leaving]);
  useEffect(
    () => () => {
      window.clearTimeout(exitTimer.current);
      setQuoteHighlight(null);
    },
    [],
  );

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
      if (!snap || !instruction.trim()) return;
      document.dispatchEvent(new CustomEvent("genyxo:revise-answer", { detail: { element: snap.bubble, selection: snap.text, instruction, label, range: snap.range } }));
      close(true);
    },
    [snap, close],
  );
  /** Switches views; the panel morphs from where it stands now. */
  const goTo = (next: View) => {
    morphFrom.current = menu.current?.getBoundingClientRect() ?? null;
    setGlide((current) => ({ ...current, shown: false }));
    setView(next);
  };
  const back = (focus: string) => {
    goTo("main");
    setDraft("");
    setMode("ask");
    requestAnimationFrame(() => menu.current?.querySelector<HTMLElement>(`[data-item="${focus}"]`)?.focus());
  };
  const switchMode = (next: Mode) => {
    if (next === mode) return;
    morphFrom.current = menu.current?.getBoundingClientRect() ?? null;
    setMode(next);
    requestAnimationFrame(() => menu.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus());
  };

  const languageName = useMemo(() => {
    const names = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames([lang], { type: "language" }) : null;
    return (code: string) => {
      const name = names?.of(code) || code;
      return name.charAt(0).toLocaleUpperCase(lang) + name.slice(1);
    };
  }, [lang]);
  const languages = useMemo(() => [...new Set([lang.split("-")[0], ...LANGUAGES])], [lang]);

  const length = snap?.text.length ?? 0;
  const mainItems: Item[] = [
    ...(SHOWN.explain(length) ? [{ id: "explain" as const, label: t("chat.selection.explain", "Explain"), icon: ICONS.explain }] : []),
    ...(SHOWN.more(length) ? [{ id: "more" as const, label: t("chat.selection.more", "Tell me more"), icon: ICONS.more }] : []),
    ...(SHOWN.simpler(length) ? [{ id: "simpler" as const, label: t("chat.selection.simpler", "Simpler"), icon: ICONS.simpler }] : []),
    ...(SHOWN.translate(Boolean(snap?.code)) ? [{ id: "translate" as const, label: t("chat.selection.translate", "Translate"), icon: ICONS.translate, submenu: true }] : []),
    { id: "ask", label: t("chat.selection.ask", "Ask…"), icon: ICONS.ask, primary: true },
  ];
  const runItem = (id: ItemId) => {
    if (id === "explain") ask(t("chat.selection.prompt_explain", "Explain this."));
    else if (id === "more") ask(t("chat.selection.prompt_more", "Tell me more about this."));
    else if (id === "simpler") ask(t("chat.selection.prompt_simpler", "Explain this in simpler words."));
    else goTo(id);
  };
  const presets = [
    { id: "shorter", label: t("chat.selection.rewrite_shorter", "Shorter"), instruction: "Make it shorter and tighter. Keep the meaning and every important fact." },
    { id: "plainer", label: t("chat.selection.rewrite_simpler", "Simpler words"), instruction: "Rewrite it in simpler, everyday words for someone new to the topic." },
    { id: "fix", label: t("chat.selection.rewrite_fix", "Fix mistakes"), instruction: "Fix grammar, spelling, and any factual or logical mistakes." },
  ];

  // The list opens with its first choice focused; Ask with its field focused.
  useEffect(() => {
    if (view === "translate") requestAnimationFrame(() => menu.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus());
    if (view === "ask") requestAnimationFrame(() => menu.current?.querySelector<HTMLTextAreaElement>("textarea")?.focus());
  }, [view]);

  /** The hover pill glides to the item under the pointer or with focus (not under Ask, which has its own colour). */
  const glideTo = (target: HTMLElement) => {
    if (target.dataset.primary) setGlide((current) => ({ ...current, shown: false }));
    else setGlide({ x: target.offsetLeft, width: target.offsetWidth, shown: true });
  };

  /** Arrow keys move along the toolbar (or down the list), letters jump, Escape steps back. */
  const onKeyDown = (event: ReactKeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (view === "main") close(true);
      else back(view);
      return;
    }
    const buttons = [...(menu.current?.querySelectorAll<HTMLElement>("[data-item]") || [])];
    const index = buttons.indexOf(document.activeElement as HTMLElement);
    if (index < 0) return;
    const vertical = view === "translate";
    const move = (to: number) => {
      event.preventDefault();
      const next = (to + buttons.length) % buttons.length;
      if (view === "main") setActive(next);
      buttons[next]?.focus();
    };
    if (event.key === (vertical ? "ArrowDown" : "ArrowRight")) move(index + 1);
    else if (event.key === (vertical ? "ArrowUp" : "ArrowLeft")) move(index - 1);
    else if (vertical && event.key === "ArrowLeft") {
      event.preventDefault();
      back(view);
    } else if (event.key === "Home") move(0);
    else if (event.key === "End") move(buttons.length - 1);
    else if (!vertical && event.key === "ArrowDown" && mainItems[index]?.submenu) {
      event.preventDefault();
      runItem(mainItems[index].id);
    } else if (!vertical && event.key.length === 1 && /\p{L}/u.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const letter = event.key.toLocaleLowerCase(lang);
      const order = [...mainItems.slice(index + 1), ...mainItems.slice(0, index + 1)];
      const match = order.find((item) => item.label.toLocaleLowerCase(lang).startsWith(letter));
      if (match) move(mainItems.indexOf(match));
    }
  };

  if (!snap) return <span className={styles.live} role="status" aria-live="polite">{announcement}</span>;

  const rewriting = mode === "rewrite" && snap.editable;
  const submit = () => (rewriting ? revise(draft.trim(), draft.trim()) : ask(draft));
  const quotePreview = snap.text.replace(/\s+/g, " ");
  const focusable = Math.min(active, mainItems.length - 1);

  return (
    <>
      <span className={styles.live} role="status" aria-live="polite">{announcement}</span>
      <div
        ref={menu}
        className={styles.menu}
        data-view={view}
        data-below={place?.below || undefined}
        data-leaving={leaving || undefined}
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
          <div
            className={styles.toolbar}
            role="toolbar"
            aria-label={t("chat.selection.label", "Selected text")}
            aria-orientation="horizontal"
            onPointerLeave={() => setGlide((current) => ({ ...current, shown: false }))}
          >
            <span className={styles.glide} aria-hidden="true" data-shown={glide.shown || undefined} style={{ width: glide.width, transform: `translateX(${glide.x}px)` }} />
            {mainItems.map((item, index) => (
              <button
                key={item.id}
                type="button"
                data-item={item.id}
                data-primary={item.primary || undefined}
                tabIndex={index === focusable ? 0 : -1}
                className={`${styles.item}${item.primary ? ` ${styles.primary}` : ""}`}
                style={{ "--i": index } as CSSProperties}
                aria-haspopup={item.submenu ? "menu" : undefined}
                aria-label={item.label}
                title={item.label}
                onPointerEnter={(event) => glideTo(event.currentTarget)}
                onFocus={(event) => {
                  setActive(index);
                  glideTo(event.currentTarget);
                }}
                onClick={() => runItem(item.id)}
              >
                {item.icon}
                <span className={styles.label}>{item.label}</span>
                {item.submenu && ICONS.chevron}
              </button>
            ))}
          </div>
        )}

        {view === "translate" && (
          <div className={`${styles.panel} ${styles.view}`}>
            <button type="button" className={styles.back} onClick={() => back("translate")} aria-label={t("chat.selection.back", "Back")}>
              {ICONS.back}
              <span>{t("chat.selection.translate_into", "Translate into")}</span>
            </button>
            <div className={styles.list} role="menu" aria-label={t("chat.selection.translate_into", "Translate into")}>
              {languages.map((code, index) => (
                <button
                  key={code}
                  type="button"
                  role="menuitem"
                  data-item={code}
                  tabIndex={index === 0 ? 0 : -1}
                  className={styles.option}
                  style={{ "--i": index } as CSSProperties}
                  onClick={() => ask(t("chat.selection.prompt_translate", "Translate this into {language}.").replace("{language}", languageName(code)))}
                >
                  {languageName(code)}
                </button>
              ))}
            </div>
          </div>
        )}

        {view === "ask" && (
          <form
            className={`${styles.ask} ${styles.view}`}
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <div className={styles.askHead}>
              <button type="button" className={styles.backIcon} onClick={() => back("ask")} aria-label={t("chat.selection.back", "Back")} title={t("chat.selection.back", "Back")}>
                {ICONS.back}
              </button>
              {snap.editable ? (
                <div className={styles.modes} role="radiogroup" aria-label={t("chat.selection.mode", "What to do with it")} data-mode={mode}>
                  <span className={styles.modeThumb} aria-hidden="true" />
                  {(["ask", "rewrite"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={mode === value}
                      tabIndex={mode === value ? 0 : -1}
                      onClick={() => switchMode(value)}
                      onKeyDown={(event) => {
                        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                          event.preventDefault();
                          switchMode(mode === "ask" ? "rewrite" : "ask");
                        }
                      }}
                    >
                      {value === "ask" ? t("chat.selection.mode_ask", "Ask") : t("chat.selection.mode_rewrite", "Rewrite")}
                    </button>
                  ))}
                </div>
              ) : (
                <span className={styles.askTitle}>{t("chat.selection.mode_ask", "Ask")}</span>
              )}
            </div>
            <span className={styles.quoteText} title={snap.text}>
              “{quotePreview}”
            </span>
            <div className={styles.field}>
              <textarea
                rows={1}
                value={draft}
                maxLength={rewriting ? 500 : 4000}
                placeholder={rewriting ? t("chat.selection.custom_placeholder", "How should it change?") : t("chat.selection.ask_placeholder", "Ask about this…")}
                aria-label={rewriting ? t("chat.selection.custom_placeholder", "How should it change?") : t("chat.selection.ask_placeholder", "Ask about this…")}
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
              <button type="submit" className={styles.send} disabled={!draft.trim()} aria-label={rewriting ? t("chat.selection.apply", "Rewrite") : t("chat.selection.send", "Send")} title={rewriting ? t("chat.selection.apply", "Rewrite") : t("chat.selection.send", "Send")}>
                {ICONS.send}
              </button>
            </div>
            {rewriting && (
              <div className={styles.presets} role="group" aria-label={t("chat.selection.quick_rewrites", "Quick rewrites")}>
                {presets.map((preset, index) => (
                  <button key={preset.id} type="button" className={styles.preset} style={{ "--i": index } as CSSProperties} onClick={() => revise(preset.instruction, preset.label)}>
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
            <p className={styles.hint}>{t("chat.selection.hint", "Enter to send · Shift+Enter for a new line · Esc to go back")}</p>
          </form>
        )}
      </div>
    </>
  );
}
