import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  FIT_STEPS,
  pageNumberBox,
  slideBoxes,
  slidePalette,
  type Slide,
  type SlideBox,
  type SlideImage,
  type SlidePart,
  type SlideStyle,
} from "@genyxo/contracts/slides-core";
import {
  autoFormat,
  caretAt,
  closestIn,
  moveItem,
  nextCell,
  rangeIn,
  setList,
  tidy,
} from "./doc-commands";
import {
  documentMarkdown,
  documentNodes,
  inlineMarkdown,
  inlineNodes,
} from "./doc-dom";
import { drawMath, pasteContent, tools } from "./doc-tools";
import { parseInline } from "./markdown-parser";
import { openExternal } from "./Markdown";
import { loadMath, watchMath } from "./math-engine";
import { usePreferences } from "./preferences-context";
import { Icon, IconButton } from "./ui";
import { commandKey } from "./platform";

export type TextPart = Exclude<SlidePart, "image">;
export type FieldHandle = Readonly<{
  part: TextPart;
  root: HTMLElement;
  settle: () => void;
}>;
export type SlideTools = Readonly<{
  change: (part: TextPart, value: string) => void;
  focus: (field: FieldHandle) => void;
  keys: (event: KeyboardEvent<HTMLElement>, field: FieldHandle) => boolean;
  files: (files: readonly File[]) => void;
  picture: (kind: "add" | "remove") => void;
  math: (node: HTMLElement) => void;
  step: (forward: boolean) => void;
}>;

const textParts: readonly TextPart[] = ["title", "body", "side"];
const isBlank = (root: HTMLElement) =>
  !root.textContent?.trim() &&
  !root.querySelector("[data-tex],figure,table,li,hr,pre,blockquote");

function fit(root: HTMLElement) {
  const box = root.parentElement;
  if (!box) return;
  for (const step of FIT_STEPS) {
    box.style.setProperty("--fit", String(step));
    if (root.scrollHeight > box.clientHeight + 1) continue;
    delete box.dataset.over;
    return;
  }
  box.dataset.over = "true";
}

function SlideField({
  part,
  box,
  source,
  hint,
  tools: edit,
}: {
  part: TextPart;
  box: SlideBox;
  source: string;
  hint: string;
  tools: SlideTools | null;
}) {
  const host = useRef<HTMLDivElement>(null);
  const known = useRef<string | null>(null);
  const editable = edit !== null;
  const title = part === "title";
  useLayoutEffect(() => {
    const root = host.current;
    if (!root || known.current === source) return;
    known.current = source;
    if (title) root.replaceChildren(...inlineNodes(parseInline(source), tools));
    else root.replaceChildren(...documentNodes(source, tools));
    root.dataset.blank = String(isBlank(root));
    fit(root);
    if (document.activeElement === root) caretAt(root, true);
  }, [source, title]);
  useLayoutEffect(() => {
    const root = host.current;
    if (!root?.parentElement) return;
    fit(root);
    const watch = new ResizeObserver(() => fit(root));
    watch.observe(root.parentElement);
    return () => watch.disconnect();
  }, [box]);
  useEffect(() => {
    const redraw = () => {
      const root = host.current;
      if (!root) return;
      const formulas = root.querySelectorAll<HTMLElement>("[data-tex]");
      for (const node of formulas)
        drawMath(node.dataset.tex ?? "", node, node.tagName === "DIV");
      fit(root);
    };
    void document.fonts.ready.then(redraw);
    if (source.includes("$")) void loadMath();
    return watchMath(redraw);
  }, [source]);

  const settle = useCallback(() => {
    const root = host.current;
    if (!root || !edit) return;
    if (!title) tidy(root);
    const value = title
      ? inlineMarkdown(root.childNodes)
          .replace(/(?:<br>\s*)+$/, "")
          .replace(/<br>/g, " ")
          .trim()
      : documentMarkdown(root);
    root.dataset.blank = String(isBlank(root));
    fit(root);
    if (value === known.current) return;
    known.current = value;
    edit.change(part, value);
  }, [edit, part, title]);
  const handle = (): FieldHandle | null =>
    host.current && { part, root: host.current, settle };

  function keys(event: KeyboardEvent<HTMLElement>) {
    const own = handle();
    if (!own || !edit || edit.keys(event, own)) return;
    const { root } = own;
    const node = rangeIn(root)?.startContainer ?? null;
    const stop = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (title) {
      if (event.key !== "Enter") return;
      stop();
      root
        .closest(".gx-slide")
        ?.querySelector<HTMLElement>('[data-part="body"] [contenteditable]')
        ?.focus();
      return;
    }
    if (event.key === " " && !event.shiftKey && !commandKey(event)) {
      if (!autoFormat(root)) return;
      stop();
      settle();
    } else if (event.key === "Tab" && closestIn(root, node, "td,th,li")) {
      stop();
      if (closestIn(root, node, "td,th")) nextCell(root, event.shiftKey);
      else moveItem(root, !event.shiftKey);
      settle();
    } else if (
      event.key === "Enter" &&
      !event.shiftKey &&
      closestIn(root, node, "pre,td,th")
    ) {
      stop();
      document.execCommand("insertLineBreak");
    } else if (event.key === "Backspace") {
      const range = rangeIn(root);
      const item = closestIn(root, node, "li");
      if (!range?.collapsed || !item) return;
      const before = document.createRange();
      before.setStart(item, 0);
      before.setEnd(range.startContainer, range.startOffset);
      if (before.toString()) return;
      stop();
      setList(root, item.parentElement?.tagName === "OL" ? "ol" : "ul");
      settle();
    }
  }

  function paste(event: ClipboardEvent) {
    const own = handle();
    const range = own && rangeIn(own.root);
    if (!own || !range || !edit) return;
    event.preventDefault();
    const { clipboardData: data } = event;
    if (data.files.length) return edit.files([...data.files]);
    if (title)
      document.execCommand(
        "insertText",
        false,
        data.getData("text/plain").replace(/\s+/g, " "),
      );
    else if (pasteContent(own.root, range, data)) {
      for (const node of Array.from(own.root.querySelectorAll("figure,hr")))
        node.remove();
      settle();
    }
  }

  return (
    <div
      ref={host}
      className="gx-slide-text"
      contentEditable={editable}
      suppressContentEditableWarning
      role={editable ? "textbox" : undefined}
      aria-multiline={editable ? !title : undefined}
      aria-label={editable ? hint : undefined}
      data-hint={editable ? hint : undefined}
      spellCheck={editable}
      onInput={settle}
      onBeforeInput={(event) => {
        const kind = (event.nativeEvent as InputEvent).inputType;
        if (kind !== "historyUndo" && kind !== "historyRedo") return;
        event.preventDefault();
        edit?.step(kind === "historyRedo");
      }}
      onKeyDown={keys}
      onPaste={paste}
      onFocus={() => {
        const own = handle();
        if (own) edit?.focus(own);
      }}
      onClick={(event) => {
        const { target } = event;
        if (!(target instanceof HTMLElement)) return;
        const link = target.closest("a");
        if (link) {
          event.preventDefault();
          if (commandKey(event)) openExternal(link.href);
        }
        const math = target.closest<HTMLElement>("[data-tex]");
        if (math && edit) edit.math(math);
        if (editable && target.dataset.task) {
          if (event.clientX >= target.getBoundingClientRect().left) return;
          target.dataset.task =
            target.dataset.task === "done" ? "open" : "done";
          settle();
        }
      }}
    />
  );
}

function SlidePicture({
  image,
  tools: edit,
}: {
  image: SlideImage | null;
  tools: SlideTools | null;
}) {
  const { t } = usePreferences();
  const host = useRef<HTMLImageElement>(null);
  const url = image?.url;
  useEffect(() => {
    const picture = host.current;
    if (!url || !picture) return;
    let current = true;
    picture.dataset.state = "loading";
    const source = url.startsWith("data:image/")
      ? Promise.resolve(url)
      : tools.image(url);
    source.then(
      (data) => {
        if (!current) return;
        picture.src = data;
        picture.dataset.state = "ready";
      },
      () => {
        if (current) picture.dataset.state = "missing";
      },
    );
    return () => {
      current = false;
    };
  }, [url]);
  if (!image)
    return edit ? (
      <button
        type="button"
        className="gx-slide-empty"
        onClick={() => edit.picture("add")}
      >
        <Icon name="image" />
        {t("Add an image", "Добавить картинку")}
      </button>
    ) : null;
  return (
    <>
      <img
        ref={host}
        alt={image.alt}
        draggable={false}
        onError={(event) => {
          event.currentTarget.dataset.state = "missing";
        }}
      />
      {edit && (
        <span className="gx-slide-picture-tools">
          <IconButton
            icon="image"
            label={t("Replace image", "Заменить картинку")}
            onClick={() => edit.picture("add")}
          />
          <IconButton
            icon="trash"
            label={t("Remove image", "Убрать картинку")}
            onClick={() => edit.picture("remove")}
          />
        </span>
      )}
    </>
  );
}

const place = (box: SlideBox): Record<string, string | number> => ({
  "--x": box.x,
  "--y": box.y,
  "--w": box.width,
  "--h": box.height,
  "--size": box.size,
});

export const SlideView = memo(function SlideView({
  slide,
  number,
  style,
  tools: edit = null,
  children,
}: {
  slide: Slide;
  number: number;
  style: SlideStyle;
  tools?: SlideTools | null;
  children?: ReactNode;
}) {
  const { t } = usePreferences();
  const palette = slidePalette(style, slide.layout);
  const boxes = slideBoxes[slide.layout];
  const hints: Readonly<Record<TextPart, string>> = {
    title:
      slide.layout === "quote"
        ? t("Who said it", "Кто сказал")
        : slide.layout === "number"
          ? "42%"
          : t("Heading", "Заголовок"),
    body:
      slide.layout === "quote"
        ? t("Quote", "Цитата")
        : slide.layout === "image"
          ? t("Caption", "Подпись")
          : slide.layout === "title"
            ? t("Subtitle", "Подзаголовок")
            : t("Text", "Текст"),
    side: t("Text", "Текст"),
  };
  return (
    <div
      className="gx-slide"
      data-layout={slide.layout}
      data-weight={style.weight}
      inert={edit === null}
      style={
        {
          "--paper": palette.background,
          "--slide-ink": palette.ink,
          "--slide-muted": palette.muted,
          "--slide-accent": palette.accent,
          "--slide-line": palette.line,
          "--slide-tint": palette.tint,
        } as Record<string, string>
      }
    >
      <div className="gx-slide-page">
        {boxes.image && (
          <div
            className="gx-slide-box is-image"
            data-part="image"
            style={place(boxes.image)}
          >
            <SlidePicture image={slide.image} tools={edit} />
          </div>
        )}
        {textParts.map((part) => {
          const box = boxes[part];
          return box && (edit || slide[part]) ? (
            <div
              key={part}
              className="gx-slide-box"
              data-part={part}
              data-anchor={box.anchor}
              data-tone={box.tone}
              data-note={
                edit
                  ? t(
                      "Too much text for one slide",
                      "Слишком много текста для одного слайда",
                    )
                  : undefined
              }
              style={place(box)}
            >
              <SlideField
                part={part}
                box={box}
                source={slide[part]}
                hint={hints[part]}
                tools={edit}
              />
            </div>
          ) : null;
        })}
        {number > 1 && slide.layout !== "section" && (
          <span className="gx-slide-page-number" style={place(pageNumberBox)}>
            {number}
          </span>
        )}
      </div>
      {children}
    </div>
  );
});
