"use client";
import { useEffect, useMemo, useState, type RefObject } from "react";
import { useLanguage } from "@/shared/i18n";
import styles from "./AnswerOutline.module.css";

type Section = { element: HTMLElement; text: string; level: 2 | 3 };

/** An outline appears for answers with this many sections or more… */
const MIN_SECTIONS = 3;
/** …that are longer than this share of the visible chat. */
const MIN_HEIGHT_SHARE = 1.15;

function readSections(content: HTMLElement): Section[] {
  return Array.from(content.querySelectorAll<HTMLElement>(":scope > .bot-message-text > :is(h1, h2, h3)"))
    .map((element) => ({ element, text: (element.textContent || "").trim(), level: element.tagName === "H3" ? (3 as const) : (2 as const) }))
    .filter((section) => section.text);
}

function goTo(section: Section) {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  section.element.scrollIntoView({ behavior: reduce ? "instant" : "smooth", block: "start" });
  // Keyboard and screen-reader users land on the heading itself.
  section.element.setAttribute("tabindex", "-1");
  section.element.focus({ preventScroll: true });
}

/**
 * "On this answer": the sections of a long answer. Beside the text on wide
 * screens, sticking while the answer scrolls and marking the section in
 * view; a folded list above the answer on narrow screens.
 */
export function AnswerOutline({ content, ready }: { content: RefObject<HTMLDivElement | null>; ready: boolean }) {
  const { t } = useLanguage();
  const [found, setSections] = useState<Section[]>([]);
  // A streaming or failed answer shows no outline.
  const sections = useMemo(() => (ready ? found : []), [ready, found]);
  const [current, setCurrent] = useState(0);

  // Read the headings once the answer has finished, and again if it changes.
  useEffect(() => {
    const root = content.current;
    if (!root || !ready) return;
    let frame = 0;
    const read = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const headings = readSections(root);
        const box = document.getElementById("chatBox");
        const long = !box || root.getBoundingClientRect().height > box.clientHeight * MIN_HEIGHT_SHARE;
        setSections(headings.length >= MIN_SECTIONS && long ? headings : []);
      });
    };
    read();
    const observer = new MutationObserver(read);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [content, ready]);

  // The section whose heading was passed last is the one being read.
  useEffect(() => {
    if (!sections.length) return;
    const box = document.getElementById("chatBox");
    const update = () => {
      const top = (box?.getBoundingClientRect().top ?? 0) + 96;
      let index = 0;
      sections.forEach((section, at) => {
        if (section.element.getBoundingClientRect().top <= top) index = at;
      });
      setCurrent(index);
    };
    update();
    box?.addEventListener("scroll", update, { passive: true });
    return () => box?.removeEventListener("scroll", update);
  }, [sections]);

  if (!sections.length) return null;
  const list = (
    <ol>
      {sections.map((section, index) => (
        <li key={index} data-level={section.level}>
          <button type="button" aria-current={index === current ? "location" : undefined} onClick={() => goTo(section)}>
            {section.text}
          </button>
        </li>
      ))}
    </ol>
  );
  const label = t("chat.outline", "Contents");
  return (
    <>
      <div className={styles.rail}>
        <nav className={styles.outline} aria-label={label}>
          <p className={styles.heading}>{label}</p>
          {list}
        </nav>
      </div>
      <details className={styles.folded}>
        <summary>
          {label}
          <span>{sections.length}</span>
        </summary>
        <nav aria-label={label}>{list}</nav>
      </details>
    </>
  );
}
