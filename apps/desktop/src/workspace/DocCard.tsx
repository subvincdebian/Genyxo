import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePreferences } from "./preferences-context";
import { Button, Icon } from "./ui";
import { commandKey } from "./platform";

export type Card =
  | Readonly<{ kind: "math"; node: HTMLElement; x: number; y: number }>
  | Readonly<{
      kind: "link";
      node: HTMLAnchorElement | null;
      range: Range | null;
      x: number;
      y: number;
    }>;

export function saveLink(card: Extract<Card, { kind: "link" }>, value: string) {
  const href = value.trim();
  if (card.node) {
    if (href) card.node.href = href;
    else card.node.replaceWith(...card.node.childNodes);
    return;
  }
  if (!href || !card.range) return;
  const link = document.createElement("a");
  link.href = href;
  if (card.range.collapsed) link.textContent = href.replace(/^https:\/\//, "");
  else link.append(card.range.extractContents());
  card.range.insertNode(link);
}

const webLink = (value: string) => {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const url = URL.parse(
    /^[a-z]+:/i.test(trimmed) ? trimmed : `https://${trimmed}`,
  );
  if (!url || !/^https?:$/.test(url.protocol)) return null;
  url.protocol = "https:";
  return url.hostname.includes(".") ? url.href : null;
};

export function DocCard({
  card,
  onMath,
  onDone,
}: {
  card: Card;
  onMath: (tex: string) => void;
  onDone: (value: string) => void;
}) {
  const { t } = usePreferences();
  const host = useRef<HTMLDivElement>(null);
  const math = card.kind === "math";
  const [value, setValue] = useState(
    math
      ? (card.node.dataset.tex ?? "")
      : (card.node?.getAttribute("href") ?? ""),
  );
  const link = math ? value : webLink(value);
  const finish = (next: string) => onDone(next);
  useLayoutEffect(() => {
    host.current?.style.setProperty("--x", `${card.x}px`);
    host.current?.style.setProperty("--y", `${card.y}px`);
  }, [card.x, card.y]);
  const leave = useRef(() => {});
  useEffect(() => {
    leave.current = () => finish(math ? value : "keep");
  });
  useEffect(() => {
    const press = (event: PointerEvent) => {
      if (event.target instanceof Node && !host.current?.contains(event.target))
        leave.current();
    };
    window.addEventListener("pointerdown", press, true);
    return () => window.removeEventListener("pointerdown", press, true);
  }, []);
  return (
    <div
      ref={host}
      className="gx-doc-card"
      role="dialog"
      aria-label={math ? t("Formula", "Формула") : t("Link", "Ссылка")}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          leave.current();
        }
        if (
          event.key === "Enter" &&
          (!math || commandKey(event)) &&
          link !== null
        ) {
          event.preventDefault();
          finish(link);
        }
      }}
    >
      {math ? (
        <textarea
          autoFocus
          rows={3}
          value={value}
          spellCheck={false}
          aria-label="LaTeX"
          placeholder="\frac{a}{b} = \sqrt{x}"
          onChange={(event) => {
            setValue(event.target.value);
            onMath(event.target.value);
          }}
        />
      ) : (
        <input
          autoFocus
          value={value}
          aria-label={t("Link address", "Адрес ссылки")}
          placeholder="https://"
          aria-invalid={link === null}
          onChange={(event) => setValue(event.target.value)}
        />
      )}
      <footer>
        {(math || card.node) && (
          <Button tone="plain" onClick={() => finish("")}>
            <Icon name="trash" />
            {t("Remove", "Убрать")}
          </Button>
        )}
        <span className="gx-grow" />
        <Button
          tone="primary"
          disabled={link === null}
          onClick={() => link !== null && finish(link)}
        >
          {t("Done", "Готово")}
        </Button>
      </footer>
    </div>
  );
}
