import {
  memo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import {
  arrowShape,
  boxAround,
  canvasColours,
  colourOf,
  darkCanvas,
  freeId,
  inkOf,
  itemBox,
  itemMarks,
  lightCanvas,
  makeItem,
  MAX_ITEMS,
  MAX_PAGES,
  pageOffset,
  parseCanvas,
  textBlock,
  writeCanvas,
  writeItem,
  type Box,
  type CanvasItem,
  type CanvasKind,
  type CanvasPaint,
  type ItemAlign,
  type ItemKind,
  type ItemWeight,
} from "@genyxo/contracts/canvas-core";
import { api } from "./api";
import { pictureData } from "./attachments";
import {
  aligned,
  copies,
  corners,
  finder,
  fitView,
  fromWorld,
  pageUnder,
  reorder,
  resized,
  snap,
  touching,
  toWorld,
  without,
  zoomAt,
  type Corner,
  type Guide,
  type Side,
  type Spot,
  type View,
} from "./canvas-edit";
import { isDark } from "./ChartEditor";
import { themeKey, watchTheme } from "./diagram-engine";
import type { IconName } from "./icons";
import { commandKey, keyText } from "./platform";
import { usePreferences } from "./preferences-context";
import { measure, SceneMarks, useSceneFonts } from "./scene-view";
import {
  Icon,
  IconButton,
  Menu,
  MenuItems,
  Popover,
  useFeedback,
  type PopoverHandle,
} from "./ui";
import { useSource, type EditorProps } from "./use-source";

type Tool = "select" | ItemKind;
type Gesture =
  | Readonly<{ kind: "pan"; x: number; y: number; view: View }>
  | Readonly<{
      kind: "move";
      start: Spot;
      items: readonly CanvasItem[];
      chosen: ReadonlySet<string>;
      single: string | null;
    }>
  | Readonly<{ kind: "size"; start: Spot; corner: Corner; item: CanvasItem }>
  | Readonly<{ kind: "area"; start: Spot; before: ReadonlySet<string> }>
  | Readonly<{ kind: "make"; start: Spot; item: CanvasItem }>
  | Readonly<{ kind: "link"; from: string }>
  | Readonly<{
      kind: "draw";
      start: Spot;
      points: (readonly [number, number])[];
    }>;

const toolIcons: Readonly<Record<Tool, IconName>> = {
  select: "cursor",
  note: "note",
  box: "square",
  oval: "oval",
  diamond: "diamond",
  text: "letters",
  image: "image",
  arrow: "arrow",
  pen: "brush",
};
const toolSets: Readonly<Record<CanvasKind, readonly Tool[]>> = {
  board: [
    "select",
    "note",
    "box",
    "oval",
    "diamond",
    "text",
    "arrow",
    "pen",
    "image",
  ],
  design: ["select", "text", "box", "oval", "image", "pen", "arrow"],
};
const toolKeys: Readonly<Record<string, Tool>> = {
  KeyV: "select",
  KeyN: "note",
  KeyR: "box",
  KeyO: "oval",
  KeyD: "diamond",
  KeyT: "text",
  KeyA: "arrow",
  KeyP: "pen",
};
const toolHints: Readonly<Partial<Record<Tool, string>>> = Object.fromEntries(
  Object.entries(toolKeys).map(([code, tool]) => [tool, code.slice(3)]),
);
const sizes = [12, 14, 16, 20, 24, 32, 40, 56, 72, 96, 128];
const nobody: ReadonlySet<string> = new Set();
const CLIP = "genyxo-canvas";
const nameOf = (id: string) => `item-${id}`;
const boardColour = () =>
  getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();

const ItemView = memo(function ItemView({
  item,
  from,
  to,
  twin,
  behind,
  paint,
  writing,
}: {
  item: CanvasItem;
  from: CanvasItem | undefined;
  to: CanvasItem | undefined;
  twin: boolean;
  behind: string;
  paint: CanvasPaint;
  writing: boolean;
}) {
  const marks = itemMarks(item, paint, measure, {
    behind,
    twin,
    hideText: writing,
    find: (id) => (id === item.from ? from : to),
  });
  const shape =
    item.kind === "arrow" && from && to
      ? arrowShape(from, to, twin ? 10 : 0).d
      : null;
  const pen =
    item.kind === "pen" && marks[0]?.kind === "path" ? marks[0].d : null;
  return (
    <g data-item={item.id} role="img" aria-label={item.text || item.kind}>
      {shape || pen ? (
        <path
          className="gx-canvas-hit"
          d={shape ?? pen ?? ""}
          strokeWidth={16}
          fill="none"
        />
      ) : (
        <rect
          className="gx-canvas-hit"
          x={item.x}
          y={item.y}
          width={item.w}
          height={item.h}
        />
      )}
      <SceneMarks marks={marks} />
    </g>
  );
});

function Colours({
  value,
  paint,
  none,
  deep = false,
  label,
  onPick,
}: {
  value: string;
  paint: CanvasPaint;
  none: boolean;
  deep?: boolean;
  label: string;
  onPick: (value: string, soon: boolean) => void;
}) {
  const { t } = usePreferences();
  const names: Readonly<Record<string, string>> = {
    white: t("White", "Белый"),
    gray: t("Gray", "Серый"),
    yellow: t("Yellow", "Жёлтый"),
    orange: t("Orange", "Оранжевый"),
    red: t("Red", "Красный"),
    pink: t("Pink", "Розовый"),
    purple: t("Purple", "Фиолетовый"),
    blue: t("Blue", "Синий"),
    green: t("Green", "Зелёный"),
    black: t("Black", "Чёрный"),
  };
  const shown = (deep ? inkOf : colourOf)(value, paint);
  return (
    <div className="gx-canvas-colours" role="group" aria-label={label}>
      <div>
        {none && (
          <button
            type="button"
            data-none
            aria-label={t("No colour", "Без цвета")}
            aria-pressed={value === "none"}
            onClick={() => onPick("none", false)}
          />
        )}
        {canvasColours.map((name) => (
          <button
            key={name}
            type="button"
            aria-label={names[name]}
            aria-pressed={value === name}
            style={{ background: (deep ? paint.inks : paint.colours)[name] }}
            onClick={() => onPick(name, false)}
          />
        ))}
      </div>
      <label>
        <input
          type="color"
          value={shown ?? "#ffffff"}
          onChange={(event) => onPick(event.target.value, true)}
        />
        {t("Your own colour", "Свой цвет")}
      </label>
    </div>
  );
}

export function CanvasEditor({
  kind,
  ...props
}: EditorProps & { kind: CanvasKind }) {
  const { editable, live, label } = props;
  const { t } = usePreferences();
  const { notify, report } = useFeedback();
  const read = useCallback((text: string) => parseCanvas(text, kind), [kind]);
  const { model, now, change, step } = useSource(props, read, writeCanvas);
  const theme = useSyncExternalStore(watchTheme, themeKey);
  useSceneFonts();
  const design = kind === "design";
  const paint = useMemo<CanvasPaint>(
    () =>
      design
        ? lightCanvas
        : {
            ...(isDark() ? darkCanvas : lightCanvas),
            background: theme && boardColour(),
          },
    [design, theme],
  );
  const dots = useId();
  const stage = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const menu = useRef<PopoverHandle>(null);
  const gesture = useRef<Gesture | null>(null);
  const placed = useRef(false);
  const [view, setView] = useState<View>({ x: 0, y: 0, zoom: 1 });
  const looking = useRef(view);
  const [tool, setTool] = useState<Tool>("select");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(nobody);
  const [page, setPage] = useState<number | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [draft, setDraft] = useState<readonly CanvasItem[] | null>(null);
  const [guides, setGuides] = useState<readonly Guide[]>([]);
  const [band, setBand] = useState<Box | null>(null);
  const [line, setLine] = useState<{ from: string; to: Spot } | null>(null);
  const [panning, setPanning] = useState<"ready" | "on" | null>(null);
  const [dropping, setDropping] = useState(false);

  const world = useMemo(() => toWorld(model), [model]);
  const shown = draft ?? world;
  const find = useMemo(() => finder(shown), [shown]);
  const links = useMemo(
    () =>
      new Set(
        shown
          .filter((item) => item.kind === "arrow")
          .map(({ from, to }) => `${from} ${to}`),
      ),
    [shown],
  );
  const selected = shown.filter(({ id }) => chosen.has(id));
  const around = boxAround(selected.map((item) => itemBox(item, find)));
  const one = selected.length === 1 ? selected[0] : null;
  const pages = useMemo(
    () =>
      design
        ? model.pages.map((own, at) => ({
            ...own,
            left: pageOffset(model.pages, at),
          }))
        : [],
    [design, model.pages],
  );

  const look = useCallback((next: View) => {
    looking.current = next;
    setView(next);
  }, []);
  const fit = useCallback(
    (most = 1) => {
      const box = stage.current;
      if (!box) return;
      const items = toWorld(now.current);
      const by = finder(items);
      const whole =
        now.current.kind === "design"
          ? now.current.pages.map((own, at) => ({
              x: pageOffset(now.current.pages, at),
              y: 0,
              w: own.width,
              h: own.height,
            }))
          : items.map((item) => itemBox(item, by));
      look(
        whole.length
          ? fitView(boxAround(whole), box.clientWidth, box.clientHeight, most)
          : { x: box.clientWidth / 2, y: box.clientHeight / 2, zoom: 1 },
      );
    },
    [look, now],
  );
  const blank = design ? !model.pages.length : !model.items.length;
  useLayoutEffect(() => {
    if (live) fit();
    else if (!placed.current) {
      fit();
      placed.current = !blank;
    }
  }, [blank, fit, live, model]);
  useEffect(() => {
    const box = stage.current;
    if (!box) return;
    let width = box.clientWidth;
    const watcher = new ResizeObserver(() => {
      if (!box.clientWidth) return;
      if (Math.abs(box.clientWidth - width) > 80) fit();
      width = box.clientWidth;
    });
    watcher.observe(box);
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const own = box.getBoundingClientRect();
      const at = { x: event.clientX - own.left, y: event.clientY - own.top };
      const known = looking.current;
      if (event.ctrlKey || event.metaKey)
        look(zoomAt(known, at, known.zoom * Math.exp(-event.deltaY * 0.002)));
      else
        look({
          ...known,
          x: known.x - (event.shiftKey ? event.deltaY : event.deltaX),
          y: known.y - (event.shiftKey ? 0 : event.deltaY),
        });
    };
    box.addEventListener("wheel", wheel, { passive: false });
    return () => {
      watcher.disconnect();
      box.removeEventListener("wheel", wheel);
    };
  }, [blank, fit, look]);

  const save = (items: readonly CanvasItem[], soon = false) =>
    change(
      {
        ...now.current,
        items: items.map((item) => fromWorld(now.current, item)),
      },
      soon,
    );
  const edit = (
    patch: (item: CanvasItem) => Partial<CanvasItem>,
    soon = false,
  ) =>
    save(
      toWorld(now.current).map((item) =>
        chosen.has(item.id) ? grown({ ...item, ...patch(item) }) : item,
      ),
      soon,
    );
  const grown = (item: CanvasItem): CanvasItem => {
    if (item.kind !== "text") return item;
    const { lines, leading } = textBlock(item, paint, measure, "#ffffff");
    return { ...item, h: Math.ceil(lines.length * leading) };
  };
  const pick = (ids: Iterable<string>) => {
    setPage(null);
    setChosen(new Set(ids));
  };
  const full = () => {
    if (now.current.items.length < MAX_ITEMS) return false;
    notify(t("There is no more room here.", "Здесь больше не помещается."), {
      tone: "error",
    });
    return true;
  };
  const add = (item: CanvasItem) => {
    if (full()) return;
    save([...toWorld(now.current), item]);
    pick([item.id]);
  };
  const spotOf = (
    event: Readonly<{ clientX: number; clientY: number }>,
  ): Spot => {
    const box = stage.current?.getBoundingClientRect();
    const { x, y, zoom } = looking.current;
    return {
      x: (event.clientX - (box?.left ?? 0) - x) / zoom,
      y: (event.clientY - (box?.top ?? 0) - y) / zoom,
    };
  };
  const middle = (): Spot => {
    const box = stage.current?.getBoundingClientRect();
    return spotOf({
      clientX: (box?.left ?? 0) + (box?.width ?? 0) / 2,
      clientY: (box?.top ?? 0) + (box?.height ?? 0) / 2,
    });
  };
  const behindOf = (item: CanvasItem) =>
    design
      ? (model.pages[pageUnder(model.pages, item.x + item.w / 2)]?.background ??
        "#ffffff")
      : paint.background;

  const write = (id: string) => {
    const item = toWorld(now.current).find((own) => own.id === id);
    if (
      !editable ||
      !item ||
      item.kind === "pen" ||
      (item.kind === "image" && item.url)
    )
      return;
    pick([id]);
    setWriting(id);
  };
  const stopWriting = () => {
    const id = writing;
    setWriting(null);
    if (!id) return;
    const items = toWorld(now.current);
    const item = items.find((own) => own.id === id);
    if (item?.kind === "text" && !item.text.trim()) {
      save(without(items, new Set([id])));
      setChosen(nobody);
    }
  };
  useEffect(() => {
    if (writing) {
      area.current?.focus({ preventScroll: true });
      area.current?.select();
    }
  }, [writing]);

  const remove = () => {
    if (page !== null) {
      change({
        ...now.current,
        pages: now.current.pages.filter((_, at) => at !== page),
        items: now.current.items
          .filter((item) => item.page !== page)
          .map((item) =>
            item.page > page ? { ...item, page: item.page - 1 } : item,
          ),
      });
      setPage(null);
      return;
    }
    if (!chosen.size) return;
    save(without(toWorld(now.current), chosen));
    setChosen(nobody);
  };
  const duplicate = () => {
    if (!chosen.size || full()) return;
    const items = toWorld(now.current);
    const made = copies(
      items,
      items.filter(({ id }) => chosen.has(id)),
      24,
    );
    save(made.items);
    pick(made.ids);
  };
  const addPage = (width: number, height: number, name: string) => {
    const known = now.current;
    if (known.pages.length >= MAX_PAGES) return;
    change({
      ...known,
      pages: [...known.pages, { width, height, name, background: "#ffffff" }],
    });
    requestAnimationFrame(() => {
      fit();
      stage.current?.focus({ preventScroll: true });
    });
  };
  async function addPictures(files: Iterable<File>, at: Spot) {
    let shift = 0;
    for (const file of files) {
      if (!file.type.startsWith("image/")) continue;
      const data = await pictureData(file);
      if (!data) {
        notify(t("This image is too large.", "Эта картинка слишком большая."), {
          tone: "error",
        });
        continue;
      }
      try {
        const picture = await createImageBitmap(file);
        const rate = Math.min(1, 360 / Math.max(picture.width, picture.height));
        const [w, h] = [
          Math.round(picture.width * rate),
          Math.round(picture.height * rate),
        ];
        picture.close();
        const url = await api.addArtifactImage(data);
        add(
          makeItem(
            "image",
            {
              id: freeId(now.current.items),
              x: Math.round(at.x - w / 2 + shift),
              y: Math.round(at.y - h / 2 + shift),
              w,
              h,
              url,
              text: file.name.replace(/\.\w+$/, ""),
            },
            design,
          ),
        );
        shift += 24;
      } catch (error) {
        report(error);
      }
    }
  }

  const idAt = (event: PointerEvent) =>
    event.target instanceof Element
      ? (event.target.closest<SVGElement>("[data-item]")?.dataset.item ?? null)
      : null;

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (event.target === area.current) return;
    if (
      event.target instanceof Element &&
      event.target.closest("button, .gx-doc-tools, .gx-canvas-zoom")
    )
      return;
    if (writing) stopWriting();
    const at = spotOf(event);
    const middleButton = event.button === 1;
    if (event.button !== 0 && !middleButton) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (middleButton || panning || !editable) {
      event.preventDefault();
      gesture.current = {
        kind: "pan",
        x: event.clientX,
        y: event.clientY,
        view: looking.current,
      };
      setPanning("on");
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const label_ = target?.closest<SVGElement>("[data-page]");
    if (label_) {
      setChosen(nobody);
      setPage(Number(label_.dataset.page));
      return;
    }
    const corner = target?.closest<SVGElement>("[data-corner]")?.dataset
      .corner as Corner | undefined;
    if (corner && one) {
      gesture.current = { kind: "size", start: at, corner, item: one };
      return;
    }
    const id = idAt(event);
    if (tool === "arrow") {
      if (id && find(id)?.kind !== "arrow" && find(id)?.kind !== "pen") {
        gesture.current = { kind: "link", from: id };
        setLine({ from: id, to: at });
      }
      return;
    }
    if (tool === "pen") {
      gesture.current = { kind: "draw", start: at, points: [[0, 0]] };
      return;
    }
    if (tool !== "select" && tool !== "image") {
      if (full()) return;
      gesture.current = {
        kind: "make",
        start: at,
        item: makeItem(
          tool,
          {
            id: freeId(now.current.items),
            ...(design && tool !== "text" ? { fill: "gray" } : {}),
            ...(design && tool === "text" ? { size: 24 } : {}),
          },
          design,
        ),
      };
      return;
    }
    if (id) {
      const next = event.shiftKey
        ? new Set(
            chosen.has(id)
              ? [...chosen].filter((own) => own !== id)
              : [...chosen, id],
          )
        : chosen.has(id)
          ? chosen
          : new Set([id]);
      setPage(null);
      setChosen(next);
      gesture.current = {
        kind: "move",
        start: at,
        items: world,
        chosen: next,
        single: event.shiftKey ? null : id,
      };
      return;
    }
    setPage(null);
    if (!event.shiftKey) setChosen(nobody);
    gesture.current = {
      kind: "area",
      start: at,
      before: event.shiftKey ? chosen : nobody,
    };
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const own = gesture.current;
    if (!own) return;
    if (own.kind === "pan") {
      look({
        ...own.view,
        x: own.view.x + event.clientX - own.x,
        y: own.view.y + event.clientY - own.y,
      });
      return;
    }
    const at = spotOf(event);
    const { zoom } = looking.current;
    if (own.kind === "link") return setLine({ from: own.from, to: at });
    if (own.kind === "draw") {
      const [x, y] = [at.x - own.start.x, at.y - own.start.y];
      const last = own.points[own.points.length - 1];
      if (Math.hypot(x - last[0], y - last[1]) < 2.5 / zoom) return;
      own.points.push([x, y]);
      setDraft([...world, inked(own)]);
      return;
    }
    const [dx, dy] = [at.x - own.start.x, at.y - own.start.y];
    if (own.kind === "area") {
      const box = {
        x: Math.min(at.x, own.start.x),
        y: Math.min(at.y, own.start.y),
        w: Math.abs(dx),
        h: Math.abs(dy),
      };
      setBand(box);
      setChosen(
        new Set([
          ...own.before,
          ...shown
            .filter((item) => touching(box, itemBox(item, find)))
            .map(({ id }) => id),
        ]),
      );
      return;
    }
    if (Math.hypot(dx, dy) * zoom < 4 && !draft) return;
    const still = (ids: ReadonlySet<string>): Box[] => [
      ...world.filter(
        (item) =>
          !ids.has(item.id) && item.kind !== "arrow" && item.kind !== "pen",
      ),
      ...pages.map((page_) => ({
        x: page_.left,
        y: 0,
        w: page_.width,
        h: page_.height,
      })),
    ];
    const free = event.altKey;
    if (own.kind === "move") {
      if (!editable) return;
      const moving = own.items.filter(
        (item) => own.chosen.has(item.id) && item.kind !== "arrow",
      );
      if (!moving.length) return;
      const by = finder(own.items);
      const box = boxAround(moving.map((item) => itemBox(item, by)));
      const [mx, my] = event.shiftKey
        ? Math.abs(dx) > Math.abs(dy)
          ? [dx, 0]
          : [0, dy]
        : [dx, dy];
      const stuck = free
        ? { dx: 0, dy: 0, guides: [] }
        : snap(
            { ...box, x: box.x + mx, y: box.y + my },
            still(own.chosen),
            6 / zoom,
          );
      setGuides(stuck.guides);
      setDraft(
        own.items.map((item) =>
          own.chosen.has(item.id) && item.kind !== "arrow"
            ? {
                ...item,
                x: Math.round(item.x + mx + stuck.dx),
                y: Math.round(item.y + my + stuck.dy),
              }
            : item,
        ),
      );
      return;
    }
    if (own.kind === "size") {
      const { item, corner } = own;
      const box = resized(
        item,
        corner,
        dx,
        dy,
        event.shiftKey || (item.kind === "image" && corner.length === 2),
      );
      setDraft(
        world.map((known) =>
          known.id === item.id ? grown({ ...known, ...box }) : known,
        ),
      );
      return;
    }
    const box = {
      x: Math.round(Math.min(at.x, own.start.x)),
      y: Math.round(Math.min(at.y, own.start.y)),
      w: Math.max(8, Math.round(Math.abs(dx))),
      h: Math.max(8, Math.round(Math.abs(dy))),
    };
    setDraft([...world, grown({ ...own.item, ...box })]);
  };
  const inked = (own: Extract<Gesture, { kind: "draw" }>) =>
    makeItem(
      "pen",
      {
        id: "drawing",
        x: Math.round(own.start.x),
        y: Math.round(own.start.y),
        points: [...own.points],
        ...(design ? { line: "black" } : {}),
      },
      design,
    );

  const up = (event: PointerEvent<HTMLDivElement>) => {
    const own = gesture.current;
    gesture.current = null;
    const items = draft;
    setDraft(null);
    setGuides([]);
    setBand(null);
    setLine(null);
    if (!own) return;
    if (own.kind === "pan") {
      setPanning(panning === "on" ? null : panning);
      return;
    }
    if (own.kind === "draw") {
      if (own.points.length > 1 && !full())
        save([...world, { ...inked(own), id: freeId(now.current.items) }]);
      return;
    }
    if (own.kind === "link") {
      const under = document
        .elementsFromPoint(event.clientX, event.clientY)
        .map((node) => node.closest<SVGElement>("[data-item]")?.dataset.item)
        .find(
          (id) =>
            id &&
            id !== own.from &&
            find(id)?.kind !== "arrow" &&
            find(id)?.kind !== "pen",
        );
      const start = find(own.from);
      const at = spotOf(event);
      if (!start || full()) return;
      const far = Math.hypot(
        at.x - start.x - start.w / 2,
        at.y - start.y - start.h / 2,
      );
      if (!under && far < Math.max(start.w, start.h)) return;
      const known = now.current.items;
      const target = under
        ? null
        : {
            ...start,
            id: freeId(known),
            text: "",
            url: "",
            x: Math.round(at.x - start.w / 2),
            y: Math.round(at.y - start.h / 2),
          };
      const to = under ?? target?.id ?? "";
      const link = makeItem("arrow", {
        id: freeId(target ? [...known, target] : known),
        from: own.from,
        to,
      });
      if (!known.some((item) => item.from === own.from && item.to === to))
        save([...world, ...(target ? [target] : []), link]);
      setTool("select");
      if (target) write(target.id);
      else pick([link.id]);
      return;
    }
    if (own.kind === "make") {
      const made =
        items?.find(({ id }) => id === own.item.id) ??
        grown({
          ...own.item,
          x: Math.round(
            own.start.x - (own.item.kind === "text" ? 0 : own.item.w / 2),
          ),
          y: Math.round(own.start.y - own.item.h / 2),
        });
      save([...world, made]);
      setTool("select");
      if (design && made.kind !== "text") pick([made.id]);
      else write(made.id);
      return;
    }
    if (items) save(items);
    else if (own.kind === "move" && own.single && chosen.size > 1)
      pick([own.single]);
  };

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target === area.current) return;
    if (event.target instanceof HTMLElement && event.target.closest("input"))
      return;
    const command = commandKey(event);
    const inside = event.target === stage.current;
    const steps: Readonly<Record<string, readonly [number, number]>> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const way = steps[event.key];
    if (command && (event.code === "KeyZ" || event.code === "KeyY")) {
      if (!editable) return;
      step(event.code === "KeyY" || event.shiftKey);
    } else if (command && event.code === "KeyA" && inside)
      pick(world.map(({ id }) => id));
    else if (command && event.code === "KeyD" && editable) duplicate();
    else if (command && event.code === "Digit0") fit();
    else if (command || event.altKey || !inside) return;
    else if (event.key === "Escape") {
      if (tool === "select" && !chosen.size && page === null) return;
      setTool("select");
      setChosen(nobody);
      setPage(null);
    } else if (event.code === "Space") {
      if (!panning) setPanning("ready");
    } else if (event.key === "Tab" && world.length) {
      const at = world.findIndex(({ id }) => chosen.has(id));
      const next = at + (event.shiftKey ? -1 : 1);
      if ((at < 0 && event.shiftKey) || next < 0 || next >= world.length)
        return;
      pick([world[next].id]);
    } else if (!editable) return;
    else if (event.key === "Delete" || event.key === "Backspace") remove();
    else if (event.key === "Enter" && one) write(one.id);
    else if (event.code === "BracketRight" && chosen.size)
      save(reorder(world, chosen, true));
    else if (event.code === "BracketLeft" && chosen.size)
      save(reorder(world, chosen, false));
    else if (way && chosen.size) {
      const far = event.shiftKey ? 10 : 1;
      edit(
        (item) => ({ x: item.x + way[0] * far, y: item.y + way[1] * far }),
        true,
      );
    } else if (
      toolKeys[event.code] &&
      toolSets[kind].includes(toolKeys[event.code])
    )
      setTool(toolKeys[event.code]);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const copy = (event: ClipboardEvent, cut: boolean) => {
    if (writing || !chosen.size || event.target !== stage.current) return;
    event.preventDefault();
    const own = world.filter(({ id }) => chosen.has(id));
    event.clipboardData.setData(
      "text/plain",
      own
        .map(({ text }) => text)
        .filter(Boolean)
        .join("\n"),
    );
    event.clipboardData.setData(
      `web application/${CLIP}`,
      own.map((item) => writeItem(item, design)).join("\n"),
    );
    if (cut && editable) remove();
  };
  const paste = (event: ClipboardEvent) => {
    if (writing || !editable || event.target !== stage.current) return;
    event.preventDefault();
    const files = [...event.clipboardData.files];
    if (files.length) return void addPictures(files, middle());
    const own = event.clipboardData.getData(`web application/${CLIP}`);
    const text = event.clipboardData.getData("text/plain").trim();
    if (own && !full()) {
      const made = copies(world, parseCanvas(own, "board").items, 24);
      save(made.items);
      pick(made.ids);
    } else if (text && !full()) {
      const at = middle();
      add(
        grown(
          makeItem(
            design || text.length > 200 ? "text" : "note",
            {
              id: freeId(now.current.items),
              x: Math.round(at.x - 100),
              y: Math.round(at.y - 60),
              text: text.slice(0, 8_000),
            },
            design,
          ),
        ),
      );
    }
  };
  const drop = (event: DragEvent) => {
    const files = [...event.dataTransfer.files];
    if (!files.length || !editable) return;
    event.preventDefault();
    event.stopPropagation();
    setDropping(false);
    void addPictures(files, spotOf(event));
  };

  const tools: Readonly<Record<Tool, string>> = {
    select: t("Select", "Выбрать"),
    note: t("Sticky note", "Стикер"),
    box: t("Rectangle", "Прямоугольник"),
    oval: t("Oval", "Овал"),
    diamond: t("Diamond", "Ромб"),
    text: t("Text", "Текст"),
    image: t("Image", "Картинка"),
    arrow: t("Arrow", "Стрелка"),
    pen: t("Pen", "Перо"),
  };
  const formats = [
    ["post", t("Post", "Пост"), 1080, 1080],
    ["story", t("Story", "История"), 1080, 1920],
    ["phone", t("Phone screen", "Экран телефона"), 390, 844],
    ["site", t("Website", "Сайт"), 1440, 900],
    ["paper", t("A4 page", "Страница A4"), 794, 1123],
  ] as const;
  const weights: Readonly<Record<ItemWeight, string>> = {
    light: t("Thin", "Тонкий"),
    regular: t("Regular", "Обычный"),
    bold: t("Bold", "Жирный"),
    heavy: t("Extra bold", "Очень жирный"),
  };
  const aligns: Readonly<Record<ItemAlign, readonly [IconName, string]>> = {
    left: ["alignLeft", t("Left", "Слева")],
    center: ["alignCenter", t("Center", "По центру")],
    right: ["alignRight", t("Right", "Справа")],
  };
  const sides: Readonly<Record<Side, string>> = {
    left: t("Align left edges", "По левому краю"),
    center: t("Align centers across", "По центру поперёк"),
    right: t("Align right edges", "По правому краю"),
    top: t("Align top edges", "По верхнему краю"),
    middle: t("Align centers down", "По центру по высоте"),
    bottom: t("Align bottom edges", "По нижнему краю"),
  };
  const lead = selected.find(({ kind: own }) => own !== "arrow") ?? selected[0];
  const lined = lead?.kind === "arrow" || lead?.kind === "pen";
  const own = page === null ? null : (model.pages[page] ?? null);
  const fillValue = own
    ? own.background
    : lined
      ? (lead?.line ?? "")
      : (lead?.fill ?? "none");
  const setFill = (value: string, soon: boolean) => {
    if (own && page !== null)
      change(
        {
          ...now.current,
          pages: now.current.pages.map((item, at) =>
            at === page
              ? {
                  ...item,
                  background: colourOf(value, lightCanvas) ?? "#ffffff",
                }
              : item,
          ),
        },
        soon,
      );
    else
      edit(
        (item) =>
          item.kind === "arrow" || item.kind === "pen"
            ? { line: value }
            : { fill: value },
        soon,
      );
  };
  const writer = writing ? find(writing) : undefined;
  const target =
    writer?.kind === "arrow"
      ? (() => {
          const from = find(writer.from);
          const to = find(writer.to);
          if (!from || !to) return null;
          const [x, y] = arrowShape(
            from,
            to,
            links.has(`${writer.to} ${writer.from}`) ? 10 : 0,
          ).middle;
          return { ...writer, x: x - 90, y: y - 12, w: 180, h: 24 };
        })()
      : writer;
  const block = target && textBlock(target, paint, measure, behindOf(target));
  const entries = [
    {
      label: t("Duplicate", "Дублировать"),
      icon: "copy" as const,
      hint: keyText("Ctrl+D"),
      onSelect: duplicate,
    },
    {
      label: t("Bring to front", "На передний план"),
      icon: "forward" as const,
      hint: "]",
      onSelect: () => save(reorder(toWorld(now.current), chosen, true)),
    },
    {
      label: t("Send to back", "На задний план"),
      icon: "back" as const,
      hint: "[",
      onSelect: () => save(reorder(toWorld(now.current), chosen, false)),
    },
    ...(selected.filter(({ kind: item }) => item !== "arrow").length > 1
      ? [
          "-" as const,
          ...(Object.keys(sides) as Side[]).map((side) => ({
            label: sides[side],
            icon: "layout" as const,
            onSelect: () => save(aligned(toWorld(now.current), chosen, side)),
          })),
        ]
      : []),
    "-" as const,
    {
      label: t("Delete", "Удалить"),
      icon: "trash" as const,
      danger: true,
      onSelect: remove,
    },
  ];

  if (design && blank)
    return (
      <div className="gx-deck gx-drawing-start">
        <div className="gx-deck-start">
          {!live && editable && (
            <>
              <h3>{t("Choose a size", "Выберите размер")}</h3>
              <div>
                {formats.slice(0, 4).map(([id, name, width, height]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => addPage(width, height, name)}
                  >
                    <Icon
                      name={
                        id === "phone"
                          ? "phone"
                          : id === "site"
                            ? "window"
                            : "design"
                      }
                    />
                    <strong>{name}</strong>
                    <small>
                      {width} × {height}
                    </small>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    );

  const { zoom } = view;
  const frame = (item: CanvasItem) => itemBox(item, find);
  const nodes = shown.map((item) => (
    <ItemView
      key={item.id}
      item={item}
      from={item.from ? find(item.from) : undefined}
      to={item.to ? find(item.to) : undefined}
      twin={links.has(`${item.to} ${item.from}`)}
      behind={behindOf(
        item.kind === "arrow" ? (find(item.from) ?? item) : item,
      )}
      paint={paint}
      writing={writing === item.id}
    />
  ));
  const starting = line && find(line.from);
  const none = !selected.length && !own;
  return (
    <div className="gx-deck gx-drawing">
      <div className="gx-deck-bar">
        <div
          className="gx-deck-tools"
          role="toolbar"
          aria-label={t("Style", "Стиль")}
          inert={!editable || none}
        >
          <Popover
            className="gx-doc-style"
            label={
              lined ? t("Line colour", "Цвет линии") : t("Fill", "Заливка")
            }
            disabled={none}
            trigger={
              <>
                <i
                  style={{
                    background:
                      (lined ? inkOf : colourOf)(fillValue, paint) ??
                      (lined
                        ? lead?.kind === "pen"
                          ? paint.ink
                          : paint.muted
                        : "none"),
                  }}
                />
                <span>{lined ? t("Line", "Линия") : t("Fill", "Заливка")}</span>
              </>
            }
          >
            {() => (
              <Colours
                value={fillValue}
                paint={own ? lightCanvas : paint}
                none={!own && !lined}
                deep={lined}
                label={t("Fill", "Заливка")}
                onPick={setFill}
              />
            )}
          </Popover>
          {!own && !lined && (
            <>
              <Popover
                className="gx-doc-style"
                label={t("Text colour", "Цвет текста")}
                disabled={none}
                trigger={
                  <>
                    <i
                      style={{
                        background: inkOf(lead?.ink ?? "", paint) ?? paint.ink,
                      }}
                    />
                    <span>{t("Text", "Текст")}</span>
                  </>
                }
              >
                {() => (
                  <Colours
                    value={lead?.ink ?? ""}
                    paint={paint}
                    none={false}
                    deep
                    label={t("Text colour", "Цвет текста")}
                    onPick={(ink, soon) => edit(() => ({ ink }), soon)}
                  />
                )}
              </Popover>
              <i />
              <Menu
                className="gx-doc-style"
                label={t("Text size", "Размер текста")}
                disabled={none}
                trigger={
                  <>
                    <span>{Math.round(lead?.size ?? 16)}</span>
                    <Icon name="down" />
                  </>
                }
                items={sizes.map((size) => ({
                  label: String(size),
                  checked: lead?.size === size,
                  onSelect: () => edit(() => ({ size })),
                }))}
              />
              <Menu
                className="gx-icon-button"
                label={t("Weight", "Насыщенность")}
                disabled={none}
                trigger={<Icon name="bold" />}
                items={(Object.keys(weights) as ItemWeight[]).map((weight) => ({
                  label: weights[weight],
                  checked: lead?.weight === weight,
                  onSelect: () => edit(() => ({ weight })),
                }))}
              />
              <Menu
                className="gx-icon-button"
                label={t("Alignment", "Выравнивание")}
                disabled={none}
                trigger={<Icon name={aligns[lead?.align ?? "left"][0]} />}
                items={(Object.keys(aligns) as ItemAlign[]).map((align) => ({
                  label: aligns[align][1],
                  icon: aligns[align][0],
                  checked: lead?.align === align,
                  onSelect: () => edit(() => ({ align })),
                }))}
              />
            </>
          )}
          <i />
          {own ? (
            <IconButton
              icon="trash"
              label={t("Delete page", "Удалить страницу")}
              onClick={remove}
            />
          ) : (
            <Menu
              className="gx-icon-button"
              label={t("Actions", "Действия")}
              disabled={none}
              trigger={<Icon name="more" />}
              items={entries}
            />
          )}
        </div>
        {design && editable && (
          <Menu
            className="gx-button is-plain"
            label={t("Add a page", "Добавить страницу")}
            trigger={
              <>
                <Icon name="plus" />
                {t("Page", "Страница")}
              </>
            }
            items={formats.map(([, name, width, height]) => ({
              label: name,
              hint: `${width} × ${height}`,
              icon: "page" as const,
              onSelect: () => addPage(width, height, name),
            }))}
          />
        )}
      </div>
      <div
        ref={stage}
        className="gx-canvas"
        data-kind={kind}
        tabIndex={0}
        role="application"
        aria-label={label}
        data-tool={editable ? tool : "select"}
        data-pan={panning ?? undefined}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          gesture.current = null;
          setDraft(null);
          setGuides([]);
          setBand(null);
          setLine(null);
          setPanning(null);
        }}
        onDoubleClick={(event) => {
          if (!editable || tool !== "select" || event.target === area.current)
            return;
          const id =
            event.target instanceof Element
              ? event.target.closest<SVGElement>("[data-item]")?.dataset.item
              : undefined;
          if (id) return write(id);
          if (
            full() ||
            (event.target instanceof Element && event.target.closest("button"))
          )
            return;
          const at = spotOf(event);
          const made = makeItem(
            design ? "text" : "note",
            { id: freeId(now.current.items) },
            design,
          );
          save([
            ...world,
            {
              ...made,
              x: Math.round(at.x - (design ? 0 : made.w / 2)),
              y: Math.round(at.y - (design ? made.h : made.h) / 2),
            },
          ]);
          write(made.id);
        }}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          const id =
            event.target instanceof Element
              ? event.target.closest<SVGElement>("[data-item]")?.dataset.item
              : undefined;
          if (!editable || !id) return;
          if (!chosen.has(id)) pick([id]);
          menu.current?.openAt(event.clientX, event.clientY);
        }}
        onKeyDown={keys}
        onKeyUp={(event) => {
          if (event.code === "Space" && panning === "ready") setPanning(null);
        }}
        onCopy={(event) => copy(event, false)}
        onCut={(event) => copy(event, true)}
        onPaste={paste}
        onDragOver={(event) => {
          if (!editable || !event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.stopPropagation();
          setDropping(true);
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={drop}
      >
        <svg className="gx-scene">
          {!design && zoom > 0.3 && (
            <>
              <pattern
                id={dots}
                width={24 * zoom}
                height={24 * zoom}
                x={view.x}
                y={view.y}
                patternUnits="userSpaceOnUse"
              >
                <circle cx={1} cy={1} r={1} className="gx-canvas-dots" />
              </pattern>
              <rect width="100%" height="100%" fill={`url(#${dots})`} />
            </>
          )}
          <g transform={`translate(${view.x} ${view.y}) scale(${zoom})`}>
            {pages.map((item, at) => (
              <g key={at}>
                <rect
                  x={item.left}
                  width={item.width}
                  height={item.height}
                  fill={item.background}
                />
                {page === at && (
                  <rect
                    className="gx-canvas-frame"
                    vectorEffect="non-scaling-stroke"
                    x={item.left}
                    width={item.width}
                    height={item.height}
                  />
                )}
              </g>
            ))}
            {nodes}
            {!writing &&
              selected.map((item) => {
                const from = find(item.from);
                const to = find(item.to);
                return (
                  item.kind === "arrow" &&
                  from &&
                  to && (
                    <path
                      key={item.id}
                      className="gx-canvas-frame"
                      vectorEffect="non-scaling-stroke"
                      d={
                        arrowShape(
                          from,
                          to,
                          links.has(`${item.to} ${item.from}`) ? 10 : 0,
                        ).d
                      }
                    />
                  )
                );
              })}
            {starting && line && (
              <path
                className="gx-canvas-frame"
                vectorEffect="non-scaling-stroke"
                d={
                  arrowShape(starting, {
                    x: line.to.x,
                    y: line.to.y,
                    w: 0,
                    h: 0,
                  }).d
                }
              />
            )}
            {guides.map(({ way, at, from, to }) => (
              <path
                key={way}
                className="gx-canvas-guide"
                vectorEffect="non-scaling-stroke"
                d={
                  way === "x" ? `M${at} ${from}V${to}` : `M${from} ${at}H${to}`
                }
              />
            ))}
            {band && (
              <rect
                className="gx-canvas-area"
                vectorEffect="non-scaling-stroke"
                x={band.x}
                y={band.y}
                width={band.w}
                height={band.h}
              />
            )}
          </g>
          {pages.map((item, at) => (
            <text
              key={at}
              className="gx-canvas-page"
              data-page={at}
              aria-pressed={page === at}
              role="button"
              x={item.left * zoom + view.x}
              y={view.y - 10}
            >
              {item.name || t(`Page ${at + 1}`, `Страница ${at + 1}`)}
            </text>
          ))}
          {!writing &&
            selected.map((item) => {
              if (item.kind === "arrow") return null;
              const box = frame(item);
              return (
                <rect
                  key={nameOf(item.id)}
                  className="gx-canvas-frame"
                  x={box.x * zoom + view.x - 1}
                  y={box.y * zoom + view.y - 1}
                  width={box.w * zoom + 2}
                  height={box.h * zoom + 2}
                  rx={2}
                />
              );
            })}
          {editable &&
            !writing &&
            one &&
            one.kind !== "arrow" &&
            one.kind !== "pen" &&
            corners.map((corner) => {
              const wide = around.w * zoom;
              const tall = around.h * zoom;
              const x =
                around.x * zoom +
                view.x +
                (corner.includes("w")
                  ? 0
                  : corner.includes("e")
                    ? wide
                    : wide / 2);
              const y =
                around.y * zoom +
                view.y +
                (corner.includes("n")
                  ? 0
                  : corner.includes("s")
                    ? tall
                    : tall / 2);
              if (corner.length === 1 && Math.min(wide, tall) < 36) return null;
              return (
                <rect
                  key={corner}
                  className="gx-canvas-handle"
                  data-corner={corner}
                  x={x - 4.5}
                  y={y - 4.5}
                  width={9}
                  height={9}
                  rx={corner.length === 1 ? 4.5 : 2.5}
                />
              );
            })}
        </svg>
        {target && block && (
          <textarea
            key={target.id}
            ref={area}
            className="gx-canvas-text"
            value={writer?.text ?? ""}
            spellCheck
            aria-label={t("Text of the item", "Текст элемента")}
            style={{
              transform: `translate(${(target.x + block.padX) * zoom + view.x}px, ${(target.y + block.top) * zoom + view.y}px) scale(${zoom})`,
              width: target.w - block.padX * 2 + 1,
              height: Math.max(1, block.lines.length) * block.leading + 2,
              color: block.ink,
              caretColor: block.ink,
              fontSize: block.size,
              fontWeight: { light: 300, regular: 400, bold: 600, heavy: 800 }[
                target.weight
              ],
              lineHeight: `${block.leading}px`,
              textAlign: target.align,
            }}
            onChange={(event) =>
              edit(() => ({ text: event.target.value.slice(0, 8_000) }), true)
            }
            onBlur={stopWriting}
            onKeyDown={(event) => {
              const undo =
                commandKey(event) &&
                (event.code === "KeyZ" || event.code === "KeyY");
              if (undo) event.stopPropagation();
              if (
                event.key !== "Escape" &&
                !(event.key === "Enter" && commandKey(event))
              )
                return;
              event.preventDefault();
              event.stopPropagation();
              stopWriting();
              stage.current?.focus({ preventScroll: true });
            }}
          />
        )}
        {blank && !live && (
          <div className="gx-canvas-hint">
            <strong>{t("An empty board", "Пустая доска")}</strong>
            {t(
              "Double-click to add a sticky note, or ask Genyxo to draw a scheme.",
              "Дважды щёлкните, чтобы добавить стикер, или попросите Genyxo нарисовать схему.",
            )}
          </div>
        )}
        {dropping && (
          <div className="gx-drop">
            {t("Drop an image here", "Отпустите картинку здесь")}
          </div>
        )}
        {editable && (
          <div
            className="gx-doc-tools"
            role="toolbar"
            aria-label={t("Tools", "Инструменты")}
          >
            {toolSets[kind].map((item) => (
              <IconButton
                key={item}
                icon={toolIcons[item]}
                label={
                  toolHints[item]
                    ? `${tools[item]} (${toolHints[item]})`
                    : tools[item]
                }
                aria-pressed={tool === item}
                onClick={() => {
                  if (item === "image") picker.current?.click();
                  else setTool(item);
                  stage.current?.focus({ preventScroll: true });
                }}
              />
            ))}
          </div>
        )}
        <div className="gx-canvas-zoom">
          <IconButton
            icon="minus"
            label={t("Zoom out", "Уменьшить")}
            onClick={() => zoomBy(1 / 1.25)}
          />
          <button
            type="button"
            title={t("Show everything (Ctrl+0)", "Показать всё (Ctrl+0)")}
            onClick={() => fit()}
          >
            {Math.round(zoom * 100)}%
          </button>
          <IconButton
            icon="plus"
            label={t("Zoom in", "Увеличить")}
            onClick={() => zoomBy(1.25)}
          />
        </div>
      </div>
      <Popover
        handle={menu}
        className="gx-sheet-anchor"
        label={t("Actions", "Действия")}
        trigger={null}
      >
        {(close) => <MenuItems items={entries} close={close} />}
      </Popover>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          void addPictures(files, middle());
        }}
      />
    </div>
  );

  function zoomBy(rate: number) {
    const box = stage.current;
    if (!box) return;
    const known = looking.current;
    look(
      zoomAt(
        known,
        { x: box.clientWidth / 2, y: box.clientHeight / 2 },
        known.zoom * rate,
      ),
    );
  }
}

export const BoardEditor = (props: EditorProps) => (
  <CanvasEditor {...props} kind="board" />
);
export const DesignEditor = (props: EditorProps) => (
  <CanvasEditor {...props} kind="design" />
);
