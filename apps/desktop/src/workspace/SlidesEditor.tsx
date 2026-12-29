import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from "react";
import {
  blankSlide,
  MAX_SLIDES,
  parseDeck,
  slideBoxes,
  slideLayouts,
  writeDeck,
  type Deck,
  type Slide,
  type SlideLayout,
} from "@genyxo/contracts/slides-core";
import { api } from "./api";
import { pictureData } from "./attachments";
import {
  blankTable,
  calmState,
  changeTable,
  closestIn,
  DocHistory,
  insertBlock,
  insertInline,
  rangeIn,
  readState,
  setAlign,
  setList,
  type DocState,
} from "./doc-commands";
import { mathNode } from "./doc-dom";
import { DocCard, saveLink, type Card } from "./DocCard";
import type { DocHandle } from "./DocEditor";
import { drawMath, tools as docTools } from "./doc-tools";
import { usePreferences } from "./preferences-context";
import { keepSlides, moveSlide, withLayout } from "./slide-edit";
import { SlideShow } from "./SlideShow";
import { SlideStyles } from "./SlideStyles";
import { SlideView, type FieldHandle, type SlideTools } from "./SlideView";
import {
  Button,
  Icon,
  IconButton,
  Menu,
  MenuItems,
  Popover,
  useFeedback,
  type IconName,
  type PopoverHandle,
} from "./ui";
import { commandKey, keyText } from "./platform";

type Model = Readonly<{ deck: Deck; at: number }>;
type Mark =
  | "bold"
  | "italic"
  | "underline"
  | "link"
  | "ul"
  | "ol"
  | "table"
  | "row"
  | "column"
  | "no-row"
  | "no-column"
  | "formula"
  | "formula-line"
  | `align-${"left" | "center" | "right"}`;

const starters: readonly SlideLayout[] = ["title", "text", "image", "blank"];
const marks: Readonly<Record<string, Mark>> = {
  KeyB: "bold",
  KeyI: "italic",
  KeyU: "underline",
  KeyK: "link",
};
const calmTitle = new Set<Mark>(["bold", "italic", "underline"]);
const clamp = (value: number, most: number) =>
  Math.max(0, Math.min(most, value));

export function SlidesEditor({
  ref,
  content,
  epoch,
  editable,
  live,
  label,
  onChange,
  onHistory,
}: {
  ref?: Ref<DocHandle>;
  content: string;
  epoch: number;
  editable: boolean;
  live: boolean;
  label: string;
  onChange: (content: string) => void;
  onHistory: (undo: boolean, redo: boolean) => void;
}) {
  const { t } = usePreferences();
  const { report, notify } = useFeedback();
  const root = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const menu = useRef<PopoverHandle>(null);
  const field = useRef<FieldHandle | null>(null);
  const spot = useRef<Range | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const drag = useRef<{ from: number; x: number; y: number } | null>(null);
  const history = useRef(new DocHistory<Model & { text: string }>());
  const started = useRef(false);
  const [model, setModel] = useState<Model>(() => ({
    deck: parseDeck(content),
    at: 0,
  }));
  const now = useRef(model);
  const [state, setState] = useState<DocState>(calmState);
  const [writing, setWriting] = useState<FieldHandle["part"] | null>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [notes, setNotes] = useState(false);
  const [showing, setShowing] = useState(false);
  const [moving, setMoving] = useState<{ from: number; to: number } | null>(
    null,
  );
  const [dropping, setDropping] = useState(false);
  const { deck, at } = model;
  const { slides } = deck;
  const slide = slides[at] as Slide | undefined;

  const latest = useRef({ content, onChange, onHistory });
  useLayoutEffect(() => {
    latest.current = { content, onChange, onHistory };
  });
  const tell = useCallback(
    () =>
      latest.current.onHistory(
        history.current.canUndo,
        history.current.canRedo,
      ),
    [],
  );
  const put = useCallback((next: Model) => {
    now.current = next;
    setModel(next);
  }, []);
  const commit = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const text = writeDeck(now.current.deck);
    history.current.push({ ...now.current, text });
    if (text !== latest.current.content) latest.current.onChange(text);
    tell();
  }, [tell]);
  const pull = useCallback(() => {
    if (timer.current !== undefined) commit();
  }, [commit]);
  const apply = useCallback(
    (slidesNext: readonly Slide[], next = now.current.at) => {
      pull();
      put({
        deck: { ...now.current.deck, slides: slidesNext },
        at: clamp(next, slidesNext.length - 1),
      });
      commit();
    },
    [commit, pull, put],
  );
  const patch = useCallback(
    (own: Partial<Slide>, soon: boolean) => {
      const { deck: known, at: index } = now.current;
      if (!soon) pull();
      put({
        deck: {
          ...known,
          slides: known.slides.map((item, place) =>
            place === index ? { ...item, ...own } : item,
          ),
        },
        at: index,
      });
      if (!soon) return commit();
      clearTimeout(timer.current);
      timer.current = setTimeout(commit, 320);
    },
    [commit, pull, put],
  );

  useLayoutEffect(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const text = latest.current.content;
    const next = keepSlides(now.current.deck, parseDeck(text));
    const own: Model = {
      deck: next,
      at: live
        ? Math.max(0, next.slides.length - 1)
        : clamp(now.current.at, next.slides.length - 1),
    };
    put(own);
    if (live) return;
    if (started.current) history.current.push({ ...own, text });
    else history.current.reset({ ...own, text });
    started.current = true;
    tell();
  }, [epoch, live, put, tell]);
  useEffect(() => pull, [pull]);
  useEffect(() => {
    strip.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [at, slides.length]);
  useEffect(() => {
    const look = () => {
      const own = field.current?.root;
      if (!own || !rangeIn(own)) return;
      spot.current = rangeIn(own)?.cloneRange() ?? null;
      const next = readState(own);
      if (next)
        setState((known) =>
          JSON.stringify(known) === JSON.stringify(next) ? known : next,
        );
    };
    document.addEventListener("selectionchange", look);
    return () => document.removeEventListener("selectionchange", look);
  }, []);
  useEffect(() => {
    document.execCommand("defaultParagraphSeparator", false, "p");
    document.execCommand("styleWithCSS", false, "false");
  }, [editable]);

  const step = useCallback(
    (forward: boolean) => {
      pull();
      const next = forward ? history.current.redo() : history.current.undo();
      if (!next) return;
      const { text, ...own } = next;
      setCard(null);
      put(own);
      latest.current.onChange(text);
      tell();
    },
    [pull, put, tell],
  );
  useImperativeHandle(
    ref,
    () => ({ undo: () => step(false), redo: () => step(true), pull }),
    [pull, step],
  );

  const show = (index: number) => {
    pull();
    field.current = null;
    setWriting(null);
    setCard(null);
    put({ ...now.current, at: clamp(index, slides.length - 1) });
  };
  const insert = (own: Slide, after = at) => {
    if (slides.length >= MAX_SLIDES) {
      notify(
        t(
          `A presentation holds up to ${MAX_SLIDES} slides.`,
          `В презентации может быть до ${MAX_SLIDES} слайдов.`,
        ),
        { tone: "error" },
      );
      return;
    }
    field.current = null;
    setWriting(null);
    apply(
      [...slides.slice(0, after + 1), own, ...slides.slice(after + 1)],
      slides.length ? after + 1 : 0,
    );
  };
  const remove = (index: number) => {
    field.current = null;
    setWriting(null);
    apply(
      slides.filter((_, own) => own !== index),
      index < at ? at - 1 : at,
    );
  };
  const move = (from: number, to: number) =>
    slides[to] && apply(moveSlide(slides, from, to), to);

  const cardPlace = (node: Element | Range) => {
    const box = node.getBoundingClientRect();
    const frame = root.current?.getBoundingClientRect();
    if (!frame) return { x: 8, y: 8 };
    return {
      x: clamp(box.left - frame.left, frame.width - 312),
      y: clamp(box.bottom - frame.top + 8, frame.height - 180),
    };
  };
  const openMath = (node: HTMLElement) =>
    setCard({ kind: "math", node, ...cardPlace(node) });

  function run(mark: Mark) {
    const own = field.current;
    if (!own || !editable) return;
    const host = own.root;
    if (own.part === "title" && !calmTitle.has(mark)) return;
    if (!rangeIn(host)) {
      host.focus({ preventScroll: true });
      if (spot.current && host.contains(spot.current.startContainer)) {
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(spot.current);
      }
    }
    pull();
    if (mark === "bold" || mark === "italic" || mark === "underline")
      document.execCommand(mark);
    else if (mark === "ul" || mark === "ol") setList(host, mark);
    else if (mark === "table") insertBlock(host, blankTable());
    else if (mark === "row") changeTable(host, "row-below");
    else if (mark === "column") changeTable(host, "column-right");
    else if (mark === "no-row") changeTable(host, "delete-row");
    else if (mark === "no-column") changeTable(host, "delete-column");
    else if (mark === "formula" || mark === "formula-line") {
      const node = mathNode("", mark === "formula-line", docTools);
      if (mark === "formula") insertInline(host, node);
      else insertBlock(host, node);
      openMath(node);
    } else if (mark === "link") {
      const range = rangeIn(host);
      if (!range) return;
      const node = closestIn(
        host,
        range.startContainer,
        "a",
      ) as HTMLAnchorElement | null;
      setCard({
        kind: "link",
        node,
        range: range.cloneRange(),
        ...cardPlace(node ?? range),
      });
      return;
    } else setAlign(host, mark.slice(6) as Parameters<typeof setAlign>[1]);
    own.settle();
    const next = readState(host);
    if (next) setState(next);
  }

  async function addPicture(files: Iterable<File>) {
    const file = Array.from(files).find((item) =>
      item.type.startsWith("image/"),
    );
    if (!file) return;
    const data = await pictureData(file);
    if (!data) {
      notify(t("This image is too large.", "Эта картинка слишком большая."), {
        tone: "error",
      });
      return;
    }
    try {
      const url = await api.addArtifactImage(data);
      const image = { url, alt: file.name.replace(/\.\w+$/, "") };
      const { deck: known, at: index } = now.current;
      const own = known.slides[index] as Slide | undefined;
      if (own && slideBoxes[own.layout].image) patch({ image }, false);
      else if (own && !own.body.trim() && !own.side.trim())
        patch({ ...withLayout(own, "image"), image }, false);
      else insert({ ...blankSlide("image"), image }, index);
    } catch (error) {
      report(error);
    }
  }

  const calls = useRef({ run, addPicture, openMath, patch, step, setWriting });
  useLayoutEffect(() => {
    calls.current = { run, addPicture, openMath, patch, step, setWriting };
  });
  const tools = useMemo<SlideTools>(
    () => ({
      change: (part, value) => calls.current.patch({ [part]: value }, true),
      focus: (own) => {
        field.current = own;
        calls.current.setWriting(own.part);
      },
      step: (forward) => calls.current.step(forward),
      keys: (event) => {
        if (!commandKey(event) || event.altKey) return false;
        const mark = marks[event.code];
        const undo = event.code === "KeyZ" || event.code === "KeyY";
        if (!undo && (!mark || event.shiftKey)) return false;
        event.preventDefault();
        event.stopPropagation();
        if (undo) calls.current.step(event.code === "KeyY" || event.shiftKey);
        else calls.current.run(mark);
        return true;
      },
      files: (files) => void calls.current.addPicture(files),
      picture: (kind) => {
        if (kind === "add") picker.current?.click();
        else calls.current.patch({ image: null }, false);
      },
      math: (node) => calls.current.openMath(node),
    }),
    [],
  );

  const layouts: Readonly<Record<SlideLayout, string>> = {
    title: t("Title slide", "Титульный"),
    section: t("Section", "Раздел"),
    text: t("Heading and text", "Заголовок и текст"),
    columns: t("Two columns", "Две колонки"),
    image: t("Image and caption", "Картинка и подпись"),
    quote: t("Quote", "Цитата"),
    number: t("Big number", "Крупное число"),
    blank: t("Blank", "Пустой"),
  };
  const icons: Readonly<Record<SlideLayout, IconName>> = {
    title: "heading",
    section: "section",
    text: "bullets",
    columns: "layout",
    image: "image",
    quote: "quote",
    number: "numbers",
    blank: "slide",
  };
  const hints: Readonly<Partial<Record<SlideLayout, string>>> = {
    title: t("Opens the presentation", "Открывает презентацию"),
    text: t("Points under a heading", "Пункты под заголовком"),
    image: t("A picture with a line below", "Картинка и строка под ней"),
    blank: t("Place anything", "Место для чего угодно"),
  };

  const slideEntries = (index: number) => [
    {
      label: t("New slide", "Новый слайд"),
      icon: "plus" as const,
      onSelect: () => insert(blankSlide("text"), index),
    },
    {
      label: t("Duplicate", "Дублировать"),
      icon: "copy" as const,
      hint: keyText("Ctrl+D"),
      onSelect: () => insert(slides[index], index),
    },
    "-" as const,
    {
      label: t("Move earlier", "Переместить раньше"),
      icon: "back" as const,
      disabled: index === 0,
      onSelect: () => move(index, index - 1),
    },
    {
      label: t("Move later", "Переместить позже"),
      icon: "forward" as const,
      disabled: index === slides.length - 1,
      onSelect: () => move(index, index + 1),
    },
    "-" as const,
    {
      label: t("Delete slide", "Удалить слайд"),
      icon: "trash" as const,
      danger: true,
      onSelect: () => remove(index),
    },
  ];

  function stripKeys(event: KeyboardEvent<HTMLElement>) {
    const forward = event.key === "ArrowDown" || event.key === "ArrowRight";
    const back = event.key === "ArrowUp" || event.key === "ArrowLeft";
    const command = commandKey(event);
    if ((forward || back) && !command) {
      const to = at + (forward ? 1 : -1);
      if (!slides[to]) return;
      if (event.altKey && editable) move(at, to);
      else show(to);
      requestAnimationFrame(() =>
        strip.current
          ?.querySelector<HTMLElement>('[aria-selected="true"]')
          ?.focus(),
      );
    } else if (event.key === "Home") show(0);
    else if (event.key === "End") show(slides.length - 1);
    else if (event.key === "Enter")
      root.current
        ?.querySelector<HTMLElement>(".gx-deck-stage [contenteditable=true]")
        ?.focus();
    else if (!editable) return;
    else if (event.key === "Delete" || event.key === "Backspace") remove(at);
    else if (command && event.code === "KeyD") insert(slides[at]);
    else if (command && event.code === "KeyZ") step(event.shiftKey);
    else if (command && event.code === "KeyY") step(true);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  const nearest = (event: PointerEvent) => {
    let best = 0;
    let least = Infinity;
    strip.current
      ?.querySelectorAll<HTMLElement>("[data-slide]")
      .forEach((node, index) => {
        const box = node.getBoundingClientRect();
        const far = Math.hypot(
          box.left + box.width / 2 - event.clientX,
          box.top + box.height / 2 - event.clientY,
        );
        if (far >= least) return;
        least = far;
        best = index;
      });
    return best;
  };
  const slidePointer = {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      const thumb =
        event.target instanceof Element &&
        event.target.closest<HTMLElement>("[data-slide]");
      if (event.button !== 0 || !thumb) return;
      drag.current = {
        from: Number(thumb.dataset.slide),
        x: event.clientX,
        y: event.clientY,
      };
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const own = drag.current;
      if (!own || !editable) return;
      if (
        !moving &&
        Math.hypot(event.clientX - own.x, event.clientY - own.y) < 6
      )
        return;
      event.currentTarget.setPointerCapture(event.pointerId);
      const to = nearest(event);
      if (moving?.to !== to) setMoving({ from: own.from, to });
    },
    onPointerUp: () => {
      const own = drag.current;
      drag.current = null;
      setMoving(null);
      if (moving && moving.from !== moving.to) move(moving.from, moving.to);
      else if (own && !moving) show(own.from);
    },
    onPointerCancel: () => {
      drag.current = null;
      setMoving(null);
    },
  };

  const aligns = [
    ["align-left", "alignLeft", t("Left", "Слева")],
    ["align-center", "alignCenter", t("Center", "По центру")],
    ["align-right", "alignRight", t("Right", "Справа")],
  ] as const satisfies readonly (readonly [Mark, IconName, string])[];
  const inText = writing === "body" || writing === "side";
  const drop = (event: DragEvent) => {
    const files = [...event.dataTransfer.files];
    if (!files.length) return;
    event.preventDefault();
    event.stopPropagation();
    setDropping(false);
    void addPicture(files);
  };
  const [target, setTarget] = useState(0);

  return (
    <div
      ref={root}
      className="gx-deck"
      data-live={live || undefined}
      onDragOver={(event) => {
        if (!editable || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.stopPropagation();
        setDropping(true);
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={drop}
    >
      <div className="gx-deck-bar">
        <div
          className="gx-deck-tools"
          role="toolbar"
          aria-label={t("Slide", "Слайд")}
          inert={!editable}
          onMouseDown={(event) => event.preventDefault()}
        >
          <Menu
            className="gx-doc-style"
            label={t("Add a slide", "Добавить слайд")}
            trigger={
              <>
                <Icon name="plus" />
                <span>{t("Slide", "Слайд")}</span>
              </>
            }
            items={slideLayouts.map((layout) => ({
              label: layouts[layout],
              icon: icons[layout],
              onSelect: () => insert(blankSlide(layout)),
            }))}
          />
          <Menu
            className="gx-doc-style"
            label={t("Slide layout", "Макет слайда")}
            disabled={!slide}
            trigger={
              <>
                <Icon name="layout" />
                <span>{t("Layout", "Макет")}</span>
              </>
            }
            items={slideLayouts.map((layout) => ({
              label: layouts[layout],
              checked: slide?.layout === layout,
              onSelect: () => slide && patch(withLayout(slide, layout), false),
            }))}
          />
          <Popover
            className="gx-doc-style"
            popupClassName="gx-looks-popover"
            role="dialog"
            label={t("Presentation style", "Стиль презентации")}
            trigger={
              <>
                <i style={{ background: deck.style.background }}>
                  <i style={{ background: deck.style.accent }} />
                </i>
                <span>{t("Style", "Стиль")}</span>
              </>
            }
          >
            {() => (
              <SlideStyles
                look={deck}
                onChange={(look) => {
                  put({
                    ...now.current,
                    deck: { ...now.current.deck, ...look },
                  });
                  clearTimeout(timer.current);
                  timer.current = setTimeout(commit, 320);
                }}
              />
            )}
          </Popover>
          <i />
          <IconButton
            icon="bold"
            label={t("Bold (Ctrl+B)", "Жирный (Ctrl+B)")}
            disabled={!writing}
            aria-pressed={Boolean(writing) && state.bold}
            onClick={() => run("bold")}
          />
          <IconButton
            icon="italic"
            label={t("Italic (Ctrl+I)", "Курсив (Ctrl+I)")}
            disabled={!writing}
            aria-pressed={Boolean(writing) && state.italic}
            onClick={() => run("italic")}
          />
          <IconButton
            icon="bullets"
            label={t("Bulleted list", "Маркированный список")}
            disabled={!inText}
            aria-pressed={inText && state.list === "ul"}
            onClick={() => run("ul")}
          />
          <IconButton
            icon="numbers"
            label={t("Numbered list", "Нумерованный список")}
            disabled={!inText}
            aria-pressed={inText && state.list === "ol"}
            onClick={() => run("ol")}
          />
          <Menu
            className="gx-icon-button"
            label={t("Alignment", "Выравнивание")}
            disabled={!inText}
            trigger={
              <Icon
                name={
                  aligns.find(([id]) => id === `align-${state.align}`)?.[1] ??
                  "alignLeft"
                }
              />
            }
            items={aligns.map(([id, icon, name]) => ({
              label: name,
              icon,
              checked: id === `align-${state.align}`,
              onSelect: () => run(id),
            }))}
          />
          <i />
          <Menu
            className="gx-icon-button"
            label={t("Insert", "Вставить")}
            disabled={!slide}
            trigger={<Icon name="image" />}
            items={[
              {
                label: t("Image", "Картинка"),
                icon: "image",
                onSelect: () => picker.current?.click(),
              },
              {
                label: t("Link (Ctrl+K)", "Ссылка (Ctrl+K)"),
                icon: "link",
                disabled: !inText,
                onSelect: () => run("link"),
              },
              {
                label: t(
                  "Formula on its own line",
                  "Формула отдельной строкой",
                ),
                icon: "formula",
                disabled: !inText,
                onSelect: () => run("formula-line"),
              },
              {
                label: t("Formula in text", "Формула в тексте"),
                icon: "formula",
                disabled: !inText,
                onSelect: () => run("formula"),
              },
              "-",
              ...(inText && state.table
                ? ([
                    {
                      label: t("Row below", "Строка ниже"),
                      icon: "plus",
                      onSelect: () => run("row"),
                    },
                    {
                      label: t("Column to the right", "Колонка справа"),
                      icon: "plus",
                      onSelect: () => run("column"),
                    },
                    {
                      label: t("Delete row", "Удалить строку"),
                      icon: "minus",
                      onSelect: () => run("no-row"),
                    },
                    {
                      label: t("Delete column", "Удалить колонку"),
                      icon: "minus",
                      onSelect: () => run("no-column"),
                    },
                  ] as const)
                : ([
                    {
                      label: t("Table", "Таблица"),
                      icon: "table",
                      disabled: !inText,
                      onSelect: () => run("table"),
                    },
                  ] as const)),
            ]}
          />
          <IconButton
            icon="note"
            label={t("Speaker notes", "Заметки докладчика")}
            disabled={!slide}
            aria-pressed={notes}
            onClick={() => setNotes(!notes)}
          />
        </div>
        <Button
          tone="plain"
          disabled={!slides.length || live}
          onClick={() => {
            pull();
            setShowing(true);
          }}
        >
          <Icon name="play" />
          {t("Show", "Показать")}
        </Button>
      </div>
      {slide ? (
        <div className="gx-deck-body">
          <div
            ref={strip}
            className="gx-deck-strip"
            data-moving={moving ? true : undefined}
            onKeyDown={stripKeys}
            {...slidePointer}
          >
            <div
              className="gx-deck-list"
              role="listbox"
              aria-label={t("Slides", "Слайды")}
            >
              {slides.map((own, index) => (
                <div
                  key={index}
                  role="option"
                  tabIndex={index === at ? 0 : -1}
                  aria-selected={index === at}
                  aria-label={`${index + 1}. ${own.title || layouts[own.layout]}`}
                  data-slide={index}
                  data-from={moving?.from === index || undefined}
                  data-drop={
                    moving && moving.to === index && moving.from !== index
                      ? moving.from < index
                        ? "after"
                        : "before"
                      : undefined
                  }
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (!editable) return;
                    show(index);
                    setTarget(index);
                    menu.current?.openAt(event.clientX, event.clientY);
                  }}
                >
                  <small>{index + 1}</small>
                  <SlideView
                    slide={own}
                    number={index + 1}
                    style={deck.style}
                  />
                </div>
              ))}
            </div>
            {editable && (
              <button
                type="button"
                className="gx-deck-add"
                aria-label={t("New slide", "Новый слайд")}
                onClick={() => insert(blankSlide("text"), slides.length - 1)}
              >
                <Icon name="plus" />
              </button>
            )}
          </div>
          <div className="gx-deck-main">
            <div className="gx-deck-stage" role="group" aria-label={label}>
              <SlideView
                key={`${at}-${slide.layout}`}
                slide={slide}
                number={at + 1}
                style={deck.style}
                tools={editable ? tools : null}
              />
            </div>
            {(notes || (slide.notes && !live)) && (
              <textarea
                key={at}
                className="gx-deck-notes"
                rows={3}
                value={slide.notes}
                readOnly={!editable}
                aria-label={t("Speaker notes", "Заметки докладчика")}
                placeholder={t(
                  "Notes for this slide. Press N during the show to open them",
                  "Заметки к слайду. Во время показа открываются клавишей N",
                )}
                onChange={(event) => patch({ notes: event.target.value }, true)}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="gx-deck-start">
          {!live && editable && (
            <>
              <h3>{t("Start with a slide", "Начните со слайда")}</h3>
              <div>
                {starters.map((layout) => (
                  <button
                    key={layout}
                    type="button"
                    onClick={() => insert(blankSlide(layout))}
                  >
                    <Icon name={icons[layout]} />
                    <strong>{layouts[layout]}</strong>
                    <small>{hints[layout]}</small>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {card && (
        <DocCard
          key={card.kind}
          card={card}
          onMath={(tex) => {
            if (card.kind !== "math") return;
            card.node.dataset.tex = tex;
            drawMath(tex, card.node, card.node.tagName === "DIV");
          }}
          onDone={(value) => {
            setCard(null);
            if (card.kind === "math") {
              if (!value.trim()) card.node.remove();
            } else if (value !== "keep") saveLink(card, value);
            field.current?.settle();
            field.current?.root.focus({ preventScroll: true });
          }}
        />
      )}
      {dropping && (
        <div className="gx-drop">
          {t("Drop an image here", "Отпустите картинку здесь")}
        </div>
      )}
      <Popover
        handle={menu}
        className="gx-sheet-anchor"
        label={t("Actions", "Действия")}
        trigger={null}
      >
        {(close) => <MenuItems items={slideEntries(target)} close={close} />}
      </Popover>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          void addPicture(files);
        }}
      />
      {showing && slide && (
        <SlideShow
          deck={deck}
          start={at}
          onEnd={(index) => {
            setShowing(false);
            show(index);
          }}
        />
      )}
    </div>
  );
}
