import { useCallback, useEffect, useRef, useState } from "react";
import { usePreferences } from "./preferences-context";
import { IconButton } from "./ui";

const blocks =
  "p, li, pre, h1, h2, h3, h4, h5, h6, td, th, button, article, section, div";

function findText(root: Element, query: string): Range[] {
  const nodes: { node: Text; start: number }[] = [];
  let all = "";
  let block: Element | null = null;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, (node) =>
    node.parentElement?.closest(".gx-find, textarea, [inert]")
      ? NodeFilter.FILTER_REJECT
      : NodeFilter.FILTER_ACCEPT,
  );
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const parent = node.parentElement?.closest(blocks) ?? null;
    if (parent !== block) all += "\n";
    block = parent;
    nodes.push({ node, start: all.length });
    all += node.data;
  }
  const place = (offset: number, end: boolean) => {
    let low = 0;
    let high = nodes.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (end ? nodes[middle].start < offset : nodes[middle].start <= offset)
        low = middle;
      else high = middle - 1;
    }
    return [nodes[low].node, offset - nodes[low].start] as const;
  };
  const pattern = new RegExp(
    query.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"),
    "giu",
  );
  const found: Range[] = [];
  for (const match of all.matchAll(pattern)) {
    const range = new Range();
    range.setStart(...place(match.index, false));
    range.setEnd(...place(match.index + match[0].length, true));
    if (range.getClientRects().length) found.push(range);
    if (found.length === 1_000) break;
  }
  return found;
}

export type FindRequest = Readonly<{ step: 0 | 1 | -1; serial: number }>;

export function FindBar({
  request,
  onClose,
}: {
  request: FindRequest;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const ranges = useRef<readonly Range[]>([]);
  const position = useRef(0);

  const show = useCallback((next: number, scroll: boolean) => {
    const total = ranges.current.length;
    const at = total ? (next + total) % total : 0;
    position.current = at;
    setIndex(at);
    setCount(total);
    const range = ranges.current[at];
    if (!range) {
      CSS.highlights.delete("gx-found");
      return;
    }
    const highlight = new Highlight(range);
    highlight.priority = 1;
    CSS.highlights.set("gx-found", highlight);
    if (scroll)
      range.startContainer.parentElement?.scrollIntoView({ block: "center" });
  }, []);

  useEffect(() => {
    const root = document.querySelector(".gx-stage");
    if (!root) return;
    const scan = () => {
      ranges.current = query.trim() ? findText(root, query.trim()) : [];
      CSS.highlights.set("gx-find", new Highlight(...ranges.current));
    };
    scan();
    show(0, true);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const observer = new MutationObserver((records) => {
      if (
        records.every(
          ({ target }) =>
            (target instanceof Element
              ? target
              : target.parentElement
            )?.closest(".gx-find"),
        )
      )
        return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        scan();
        show(position.current, false);
      }, 200);
    });
    observer.observe(root, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      CSS.highlights.delete("gx-find");
      CSS.highlights.delete("gx-found");
    };
  }, [query, show]);

  useEffect(() => {
    if (request.step) show(position.current + request.step, true);
    else {
      input.current?.focus();
      input.current?.select();
    }
  }, [request, show]);

  return (
    <div className="gx-find" role="search">
      <input
        ref={input}
        value={query}
        maxLength={200}
        placeholder={t("Find on this page", "Найти на странице")}
        aria-label={t("Find on this page", "Найти на странице")}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            show(position.current + (event.shiftKey ? -1 : 1), true);
          } else if (event.key === "Escape") {
            event.preventDefault();
            onClose();
          }
        }}
      />
      <span role="status">
        {query.trim() && `${count ? index + 1 : 0} / ${count}`}
      </span>
      <IconButton
        icon="down"
        className="is-up"
        label={t("Previous (Shift+F3)", "Предыдущее (Shift+F3)")}
        disabled={!count}
        onClick={() => show(position.current - 1, true)}
      />
      <IconButton
        icon="down"
        label={t("Next (F3)", "Следующее (F3)")}
        disabled={!count}
        onClick={() => show(position.current + 1, true)}
      />
      <IconButton
        icon="close"
        label={t("Close", "Закрыть")}
        onClick={onClose}
      />
    </div>
  );
}
