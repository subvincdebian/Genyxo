import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
  type PointerEvent,
  type Ref,
} from "react";
import {
  blankSheet,
  cellBox,
  cellName,
  columnName,
  formulaTokens,
  functionNames,
  MAX_COLUMNS,
  MAX_ROWS,
  parseBook,
  SheetCalc,
  SheetFault,
  showCell,
  writeBook,
  type Book,
  type CellSpot,
  type CellStyle,
} from "@genyxo/contracts/sheet-core";
import { DocHistory } from "./doc-commands";
import type { DocHandle } from "./DocEditor";
import { usePreferences } from "./preferences-context";
import {
  boxName,
  boxOf,
  clearBox,
  copyBox,
  editText,
  fillFrom,
  freeName,
  inBox,
  jump,
  looksLikeHead,
  moveSheet,
  pasteTable,
  rawOf,
  readTyped,
  renameSheet,
  resizeAxis,
  select,
  sortRows,
  styleBox,
  summary,
  widthOf,
  writeCells,
  type Clip,
  type Selection,
  type SheetAxis,
} from "./sheet-edit";
import { ColumnFilter, SheetToolbar, type SheetCommand } from "./SheetTools";
import {
  Icon,
  IconButton,
  MenuItems,
  Popover,
  type MenuEntry,
  type PopoverHandle,
} from "./ui";
import { commandKey } from "./platform";

type Model = Readonly<{ book: Book; sheet: number; selection: Selection }>;
type Draft = Readonly<{ text: string; mode: "type" | "edit" }>;
type Drag =
  | Readonly<{ kind: "select" }>
  | Readonly<{ kind: "axis"; axis: SheetAxis }>
  | Readonly<{ kind: "fill"; to: CellSpot | null }>
  | Readonly<{ kind: "pick"; start: number; end: number; from: CellSpot }>
  | Readonly<{ kind: "width"; column: number; from: number; size: number }>;
type Target = Readonly<{
  kind: "column" | "row" | "cell" | "tab";
  index: number;
}>;
type Filters = ReadonlyMap<string, ReadonlyMap<number, ReadonlySet<string>>>;

const common = [
  "SUM",
  "IF",
  "AVERAGE",
  "COUNT",
  "MIN",
  "MAX",
  "ROUND",
  "SUMIF",
  "COUNTIF",
  "VLOOKUP",
  "XLOOKUP",
  "TODAY",
];
const origin: CellSpot = { row: 0, column: 0 };
const typing = /[=(,;+\-*/^&<>:]\s*$/;
const unit = () =>
  parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;

function naturalWidths(
  book: Book,
  at: number,
  calc: SheetCalc,
  locale: string,
) {
  const sheet = book[at];
  const sizes: number[] = [];
  const rows = Math.min(sheet.rows.length, 200);
  for (let row = 0; row < rows; row += 1)
    sheet.rows[row].forEach((_, column) => {
      if (sheet.widths.has(column)) return;
      const style = sheet.styles.get(cellName(row, column));
      const text = showCell(calc.cell(at, row, column), style, locale);
      const longest = text
        .split("\n")
        .reduce((most, line) => Math.max(most, line.length), 0);
      sizes[column] = Math.max(
        sizes[column] ?? 0,
        Math.min(300, longest * (style?.bold ? 8 : 7.3) + 22),
      );
    });
  return sizes;
}

export function SheetEditor({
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
  const { t, locale } = usePreferences();
  const first = t("Sheet 1", "Лист 1");
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const bar = useRef<HTMLInputElement>(null);
  const menu = useRef<PopoverHandle>(null);
  const drag = useRef<Drag | null>(null);
  const clip = useRef<Clip | null>(null);
  const caret = useRef<number | null>(null);
  const history = useRef(new DocHistory<Model & { text: string }>());
  const started = useRef(false);
  const [model, setModel] = useState<Model>(() => ({
    book: parseBook(content, first),
    sheet: 0,
    selection: select(origin),
  }));
  const [draft, setDraft] = useState<Draft | null>(null);
  const [choice, setChoice] = useState(0);
  const [view, setView] = useState({
    top: 0,
    left: 0,
    width: 800,
    height: 600,
  });
  const [target, setTarget] = useState<Target | null>(null);
  const [filters, setFilters] = useState<Filters>(new Map());
  const [ghost, setGhost] = useState<CellSpot | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [scale] = useState(unit);
  const { book, selection } = model;
  const at = Math.min(model.sheet, book.length - 1);
  const sheet = book[at];
  const box = boxOf(selection);
  const active = selection.at;
  const [ROW, HEAD, SIDE] = [28 * scale, 27 * scale, 46 * scale];

  const latest = useRef({ content, onChange, onHistory, first });
  useLayoutEffect(() => {
    latest.current = { content, onChange, onHistory, first };
  });
  const tell = useCallback(
    () =>
      latest.current.onHistory(
        history.current.canUndo,
        history.current.canRedo,
      ),
    [],
  );
  useLayoutEffect(() => {
    const text = latest.current.content;
    const next = parseBook(text, latest.current.first);
    setDraft(null);
    setModel((now) => {
      const own: Model = {
        book: next,
        sheet: live ? next.length - 1 : Math.min(now.sheet, next.length - 1),
        selection: now.selection,
      };
      if (!live) {
        if (started.current) history.current.push({ ...own, text });
        else history.current.reset({ ...own, text });
        started.current = true;
      }
      return own;
    });
    tell();
  }, [epoch, live, tell]);

  const calc = useMemo(() => new SheetCalc(book), [book]);
  const natural = useMemo(
    () => naturalWidths(book, at, calc, locale),
    [at, book, calc, locale],
  );
  const chosen = filters.get(sheet.name);
  const headRows = sheet.freeze || (looksLikeHead(sheet) ? 1 : 0);
  const shownText = (row: number, column: number) =>
    showCell(
      calc.cell(at, row, column),
      sheet.styles.get(cellName(row, column)),
      locale,
    );
  const order: number[] = [];
  const filled = Math.max(
    sheet.rows.length,
    box.to.row < MAX_ROWS - 1 ? selection.to.row + 1 : 0,
  );
  const tall = chosen?.size
    ? sheet.rows.length
    : Math.min(
        MAX_ROWS,
        Math.max(filled + 20, Math.ceil(view.height / ROW) + 1),
      );
  for (let row = 0; row < tall; row += 1)
    if (
      row < headRows ||
      !chosen?.size ||
      [...chosen].every(([column, values]) =>
        values.has(shownText(row, column)),
      )
    )
      order.push(row);
  const place = new Map(order.map((row, index) => [row, index]));
  const lefts = [SIDE];
  const wide = Math.max(
    widthOf(sheet) + 3,
    active.column + 2,
    selection.to.column < MAX_COLUMNS - 1 ? selection.to.column + 2 : 0,
  );
  for (
    let column = 0;
    column < MAX_COLUMNS &&
    (column < wide || lefts[lefts.length - 1] < view.width);
    column += 1
  )
    lefts.push(
      lefts[column] +
        (sheet.widths.get(column) ?? Math.max(96, natural[column] ?? 0)) *
          scale,
    );
  const columns = lefts.length - 1;
  const frozen = Math.min(sheet.freeze, order.length);
  const canvasHeight = HEAD + order.length * ROW;
  const topOf = (row: number) => {
    const index = place.get(row) ?? 0;
    return HEAD + index * ROW + (index < frozen ? view.top : 0);
  };
  const covered = (row: number) =>
    (place.get(row) ?? 0) >= frozen &&
    topOf(row) < view.top + HEAD + frozen * ROW - ROW / 2;

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const read = () =>
      setView({
        top: element.scrollTop,
        left: element.scrollLeft,
        width: element.clientWidth,
        height: element.clientHeight,
      });
    read();
    const watch = new ResizeObserver(read);
    watch.observe(element);
    element.addEventListener("scroll", read, { passive: true });
    return () => {
      watch.disconnect();
      element.removeEventListener("scroll", read);
    };
  }, []);
  useLayoutEffect(() => {
    const spot = caret.current;
    const own =
      document.activeElement === bar.current ? bar.current : field.current;
    caret.current = null;
    if (spot !== null) own?.setSelectionRange(spot, spot);
  });

  const written = sheet.rows.length;
  useLayoutEffect(() => {
    const element = scroller.current;
    if (live && element)
      element.scrollTop = HEAD + (written + 1) * ROW - element.clientHeight;
  }, [HEAD, ROW, at, live, written]);

  const reveal = ({ row, column }: CellSpot) => {
    const element = scroller.current;
    const index = place.get(row) ?? Math.min(row, order.length);
    if (!element) return;
    const left = lefts[column] ?? lefts[lefts.length - 1];
    const right = lefts[column + 1] ?? left + 96 * scale;
    if (left - SIDE < element.scrollLeft) element.scrollLeft = left - SIDE;
    else if (right > element.scrollLeft + element.clientWidth)
      element.scrollLeft = right - element.clientWidth;
    if (index < frozen) return;
    const top = HEAD + index * ROW;
    if (top - HEAD - frozen * ROW < element.scrollTop)
      element.scrollTop = top - HEAD - frozen * ROW;
    else if (top + ROW > element.scrollTop + element.clientHeight)
      element.scrollTop = top + ROW - element.clientHeight;
  };
  const focus = () => field.current?.focus({ preventScroll: true });
  const go = (next: Selection, show = next.to) => {
    setModel((now) => ({ ...now, selection: next }));
    reveal(show);
  };
  const apply = (next: Partial<Model>) => {
    const own: Model = { ...model, sheet: at, ...next };
    setModel(own);
    if (!next.book || next.book === book) return;
    const text = writeBook(own.book);
    history.current.push({ ...own, text });
    latest.current.onChange(text);
    tell();
  };

  const finish = (): Book => {
    if (!draft) return book;
    setDraft(null);
    if (!editable) return book;
    const { row, column } = active;
    let { text } = draft;
    if (text.startsWith("=")) {
      const open = formulaTokens(text).reduce(
        (sum, token) =>
          sum + (token.text === "(" ? 1 : token.text === ")" ? -1 : 0),
        0,
      );
      text += ")".repeat(Math.max(0, Math.min(8, open)));
    }
    if (text === editText(rawOf(sheet, row, column), locale)) return book;
    const typed = readTyped(text, locale);
    let next = writeCells(book, at, [{ row, column, value: typed.value }]);
    if (typed.format)
      next = styleBox(
        next,
        at,
        { from: active, to: active },
        { format: typed.format },
      );
    apply({ book: next });
    return next;
  };
  const edit = (text: string, mode: Draft["mode"]) => {
    if (!editable) return;
    caret.current = text.length;
    setChoice(0);
    setDraft({ text, mode });
    reveal(active);
  };
  const step = (forward: boolean) => {
    if (draft) return setDraft(null);
    const next = forward ? history.current.redo() : history.current.undo();
    if (!next) return;
    const { text, ...own } = next;
    setModel(own);
    latest.current.onChange(text);
    tell();
  };
  const leave = useRef({ finish, step });
  useLayoutEffect(() => {
    leave.current = { finish, step };
  });
  useEffect(() => () => void leave.current.finish(), []);
  useImperativeHandle(
    ref,
    () => ({
      undo: () => leave.current.step(false),
      redo: () => leave.current.step(true),
      pull: () => {
        if (!root.current?.contains(document.activeElement))
          leave.current.finish();
      },
    }),
    [],
  );

  const near = (row: number, by: number) => {
    const index = (place.get(row) ?? 0) + by;
    return order[Math.max(0, Math.min(order.length - 1, index))] ?? row;
  };
  const move = (dy: number, dx: number, from = active): CellSpot => ({
    row: near(from.row, dy),
    column: Math.max(0, Math.min(MAX_COLUMNS - 1, from.column + dx)),
  });

  const word =
    draft?.text.startsWith("=") &&
    /(?:^=|[^A-Za-z\d.$"'])([A-Za-z][A-Za-z\d.]*)$/.exec(draft.text)?.[1];
  const offers = word
    ? [...new Set([...common, ...functionNames])]
        .filter(
          (name) =>
            name.startsWith(word.toUpperCase()) && name !== word.toUpperCase(),
        )
        .slice(0, 6)
    : [];
  const accept = (name: string) => {
    if (!draft || !word) return;
    const text = `${draft.text.slice(0, -word.length)}${name}(`;
    caret.current = text.length;
    setChoice(0);
    setDraft({ ...draft, text });
  };

  function run(command: SheetCommand) {
    if (!editable) return;
    const now = finish();
    const own = now[at];
    switch (command.kind) {
      case "style":
        apply({ book: styleBox(now, at, box, command.style) });
        break;
      case "digits": {
        const style = own.styles.get(cellName(active.row, active.column));
        const { value } = calc.cell(at, active.row, active.column);
        const shown = typeof value === "number" ? String(value) : "";
        const digits =
          style?.digits ??
          (/^(?:uah|usd|eur|gbp)$/.test(style?.format ?? "")
            ? 2
            : Math.min(4, /\.(\d+)$/.exec(shown)?.[1].length ?? 0));
        apply({
          book: styleBox(now, at, box, {
            digits: Math.max(0, Math.min(9, digits + command.by)),
            format: style?.format ?? "number",
          }),
        });
        break;
      }
      case "freeze":
        apply({
          book: now.map((page, index) =>
            index === at
              ? { ...page, freeze: page.freeze ? 0 : Math.max(1, headRows) }
              : page,
          ),
        });
        break;
      case "total": {
        const { from, to } = box;
        if (from.row === to.row && from.column === to.column) {
          let top = from.row;
          while (
            top > 0 &&
            typeof calc.cell(at, top - 1, from.column).value === "number"
          )
            top -= 1;
          const range =
            top < from.row
              ? `${cellName(top, from.column)}:${cellName(from.row - 1, from.column)}`
              : "";
          edit(`=${command.name}(${range}`, "edit");
          break;
        }
        const last = Math.min(to.row, Math.max(own.rows.length - 1, from.row));
        const line = rawOf(own, last, to.column) ? last + 1 : last;
        const writes = Array.from(
          { length: Math.min(to.column, widthOf(own)) - from.column + 1 },
          (_, index) => {
            const column = from.column + index;
            return {
              row: line,
              column,
              value: `=${command.name}(${cellName(from.row, column)}:${cellName(line - 1, column)})`,
            };
          },
        );
        apply({
          book: writeCells(now, at, writes),
          selection: select(
            { row: line, column: from.column },
            { row: line, column: to.column },
          ),
        });
        break;
      }
      case "insert":
      case "delete": {
        const { axis, kind } = command;
        const low = box.from[axis];
        const count = box.to[axis] - low + 1;
        const index = command.after ? box.to[axis] + 1 : low;
        apply({
          book: resizeAxis(
            now,
            at,
            axis,
            index,
            kind === "insert" ? count : -count,
          ),
          selection:
            kind === "insert" && command.after
              ? select(
                  { ...box.from, [axis]: index },
                  { ...box.to, [axis]: index + count - 1 },
                )
              : selection,
        });
        break;
      }
      case "clear":
        apply({ book: clearBox(now, at, box) });
    }
    focus();
  }

  const sort = (column: number, down: boolean) => {
    apply({ book: sortRows(finish(), at, column, down, locale) });
    focus();
  };
  const filter = (column: number, values: ReadonlySet<string> | null) =>
    setFilters((now) => {
      const next = new Map(now);
      const own = new Map(next.get(sheet.name));
      if (values) own.set(column, values);
      else own.delete(column);
      next.set(sheet.name, own);
      return next;
    });

  function spotAt(
    event: PointerEvent,
  ): CellSpot & { zone: "cell" | SheetAxis } {
    const frame = scroller.current?.getBoundingClientRect();
    const x = event.clientX - (frame?.left ?? 0);
    const y = event.clientY - (frame?.top ?? 0);
    const across = x + view.left;
    const index =
      y < HEAD + frozen * ROW
        ? Math.floor((y - HEAD) / ROW)
        : Math.floor((y + view.top - HEAD) / ROW);
    let column = lefts.findIndex((left) => left > across) - 1;
    if (column < 0) column = across < SIDE ? 0 : columns - 1;
    return {
      row: order[Math.max(0, Math.min(order.length - 1, index))] ?? 0,
      column,
      zone: y < HEAD ? "column" : x < SIDE ? "row" : "cell",
    };
  }
  const axisSelection = (
    axis: SheetAxis,
    from: CellSpot,
    to: CellSpot,
  ): Selection =>
    axis === "row"
      ? select(
          { row: from.row, column: 0 },
          { row: to.row, column: MAX_COLUMNS - 1 },
        )
      : select(
          { row: 0, column: from.column },
          { row: MAX_ROWS - 1, column: to.column },
        );
  const insertRef = (
    from: CellSpot,
    to: CellSpot,
    start: number,
    end: number,
  ) => {
    if (!draft) return end;
    const name = boxName(boxOf(select(from, to)));
    caret.current = start + name.length;
    setDraft({
      ...draft,
      text: draft.text.slice(0, start) + name + draft.text.slice(end),
    });
    return start + name.length;
  };

  function press(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !(event.target instanceof Element)) return;
    if (
      event.target.closest("button, textarea[data-editing], .gx-sheet-offers")
    )
      return;
    const frame = scroller.current?.getBoundingClientRect();
    if (
      frame &&
      (event.clientX > frame.left + view.width ||
        event.clientY > frame.top + view.height)
    )
      return;
    event.preventDefault();
    const { zone, ...spot } = spotAt(event);
    const grip = event.target.closest<HTMLElement>("[data-grip]");
    const handle = event.target.closest(".gx-sheet-fill");
    canvas.current?.setPointerCapture(event.pointerId);
    if (grip && editable) {
      const column = Number(grip.dataset.grip);
      drag.current = {
        kind: "width",
        column,
        from: event.clientX,
        size: (lefts[column + 1] - lefts[column]) / scale,
      };
      return;
    }
    if (handle) {
      drag.current = { kind: "fill", to: null };
      return;
    }
    const own =
      document.activeElement === bar.current ? bar.current : field.current;
    const end = own?.selectionStart ?? draft?.text.length ?? 0;
    if (
      zone === "cell" &&
      draft?.text.startsWith("=") &&
      typing.test(draft.text.slice(0, end))
    ) {
      drag.current = {
        kind: "pick",
        start: end,
        end: insertRef(spot, spot, end, end),
        from: spot,
      };
      return;
    }
    finish();
    focus();
    if (zone === "cell") {
      drag.current = { kind: "select" };
      go(event.shiftKey ? select(active, spot) : select(spot));
      return;
    }
    drag.current = { kind: "axis", axis: zone };
    setModel((now) => ({
      ...now,
      selection: axisSelection(zone, event.shiftKey ? active : spot, spot),
    }));
  }

  function slide(event: PointerEvent<HTMLDivElement>) {
    const now = drag.current;
    if (!now) return;
    if (now.kind === "width") {
      const size = Math.round(
        Math.max(
          32,
          Math.min(900, now.size + (event.clientX - now.from) / scale),
        ),
      );
      setModel((own) => ({
        ...own,
        book: own.book.map((page, index) =>
          index === at
            ? { ...page, widths: new Map(page.widths).set(now.column, size) }
            : page,
        ),
      }));
      return;
    }
    const { row, column } = spotAt(event);
    const spot = { row, column };
    if (now.kind === "axis") {
      setModel((own) => ({
        ...own,
        selection: axisSelection(now.axis, own.selection.at, spot),
      }));
      return;
    }
    if (now.kind === "pick") {
      const end = insertRef(now.from, spot, now.start, now.end);
      drag.current = { ...now, end };
      return;
    }
    if (now.kind === "fill") {
      const down = Math.max(row - box.to.row, box.from.row - row, 0) * ROW;
      const across =
        Math.max(column - box.to.column, box.from.column - column, 0) *
        96 *
        scale;
      const to =
        !down && !across
          ? null
          : down >= across
            ? { row, column: box.to.column }
            : { row: box.to.row, column };
      drag.current = { kind: "fill", to };
      setGhost(to);
      if (to) reveal(to);
      return;
    }
    if (selection.to.row !== row || selection.to.column !== column)
      go(select(active, spot));
  }

  function release() {
    const now = drag.current;
    drag.current = null;
    setGhost(null);
    if (now?.kind === "fill" && now.to) {
      const area = {
        from: {
          row: Math.min(box.from.row, now.to.row),
          column: Math.min(box.from.column, now.to.column),
        },
        to: {
          row: Math.max(box.to.row, now.to.row),
          column: Math.max(box.to.column, now.to.column),
        },
      };
      apply({
        book: fillFrom(book, at, box, area),
        selection: select(area.from, area.to),
      });
    }
    if (now?.kind === "width") apply({ book: [...book] });
  }

  const openMenu = (next: Target, x: number, y: number) => {
    setTarget(next);
    menu.current?.openAt(x, y);
  };

  function keys(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing) return;
    const command = commandKey(event);
    const stop = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    const { key, shiftKey } = event;
    if (command && !event.altKey) {
      if (event.code === "KeyZ" || event.code === "KeyY") {
        stop();
        step(event.code === "KeyY" || shiftKey);
        return;
      }
      if (draft) return;
      const style = sheet.styles.get(cellName(active.row, active.column));
      if (event.code === "KeyB" && !shiftKey) {
        stop();
        run({ kind: "style", style: { bold: !style?.bold } });
      } else if (event.code === "KeyI" && !shiftKey) {
        stop();
        run({ kind: "style", style: { italic: !style?.italic } });
      } else if (event.code === "KeyA" && !shiftKey) {
        stop();
        go(
          select(origin, {
            row: Math.max(0, sheet.rows.length - 1),
            column: Math.max(0, widthOf(sheet) - 1),
          }),
          active,
        );
      }
    }
    if (draft) {
      if (offers.length && /^(?:Arrow(?:Up|Down)|Tab|Enter)$/.test(key)) {
        stop();
        if (key === "Tab" || key === "Enter")
          accept(offers[choice] ?? offers[0]);
        else
          setChoice(
            (choice + (key === "ArrowDown" ? 1 : -1) + offers.length) %
              offers.length,
          );
        return;
      }
      if (key === "Escape") {
        stop();
        setDraft(null);
        focus();
        return;
      }
      if (key === "Enter" && event.altKey) {
        stop();
        const own = field.current;
        const spot = own?.selectionStart ?? draft.text.length;
        caret.current = spot + 1;
        setDraft({
          mode: "edit",
          text: `${draft.text.slice(0, spot)}\n${draft.text.slice(own?.selectionEnd ?? spot)}`,
        });
        return;
      }
      const arrow =
        draft.mode === "type" &&
        !draft.text.startsWith("=") &&
        key.startsWith("Arrow");
      if (key !== "Enter" && key !== "Tab" && !arrow) return;
    }
    const shift = (next: CellSpot, extend = shiftKey) => {
      stop();
      finish();
      go(extend ? select(active, next) : select(next));
      focus();
    };
    const from = shiftKey && !draft ? selection.to : active;
    const page = Math.max(1, Math.floor(view.height / ROW) - 3);
    const ways: Readonly<Record<string, readonly [number, number]>> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    };
    const way = ways[key];
    if (way)
      return shift(
        command ? jump(sheet, from, ...way) : move(way[0], way[1], from),
      );
    if (key === "Enter" && !command)
      return shift(move(shiftKey ? -1 : 1, 0), false);
    if (key === "Tab") return shift(move(0, shiftKey ? -1 : 1), false);
    if (key === "PageDown" || key === "PageUp")
      return shift(move(key === "PageDown" ? page : -page, 0, from));
    if (key === "Home")
      return shift({ row: command ? 0 : from.row, column: 0 });
    if (key === "End")
      return shift({
        row: command ? Math.max(0, sheet.rows.length - 1) : from.row,
        column: Math.max(
          0,
          (command ? widthOf(sheet) : (sheet.rows[from.row]?.length ?? 0)) - 1,
        ),
      });
    if (draft) return;
    if (key === "F2") {
      stop();
      edit(editText(rawOf(sheet, active.row, active.column), locale), "edit");
    } else if (key === "Delete" || key === "Backspace") {
      stop();
      run({ kind: "clear" });
    }
  }

  const copy = (event: ClipboardEvent, cut: boolean) => {
    if (draft) return;
    event.preventDefault();
    clip.current = copyBox(book, at, box, locale, cut && editable);
    event.clipboardData.setData("text/plain", clip.current.text);
  };
  const paste = (text: string) => {
    if (!editable || !text) return;
    apply(pasteTable(book, at, selection, text, clip.current, locale));
    if (clip.current?.cut) clip.current = null;
  };
  const useClipboard = async (kind: "copy" | "cut" | "paste") => {
    if (kind === "paste")
      return paste(await navigator.clipboard.readText().catch(() => ""));
    clip.current = copyBox(book, at, box, locale, kind === "cut");
    await navigator.clipboard.writeText(clip.current.text).catch(() => {});
  };

  const addSheet = () => {
    const now = finish();
    const name = freeName(now, t("Sheet", "Лист") + ` ${now.length + 1}`);
    apply({
      book: [...now, blankSheet(name)],
      sheet: now.length,
      selection: select(origin),
    });
    focus();
  };
  const showSheet = (index: number) => {
    finish();
    setModel((now) => ({ ...now, sheet: index, selection: select(origin) }));
    scroller.current?.scrollTo(0, 0);
    focus();
  };

  const entries = (): readonly MenuEntry[] => {
    if (!target) return [];
    const { kind, index } = target;
    if (kind === "tab")
      return [
        {
          label: t("Rename", "Переименовать"),
          icon: "pencil",
          onSelect: () => setRenaming(index),
        },
        {
          label: t("Move left", "Сдвинуть влево"),
          icon: "back",
          disabled: index === 0,
          onSelect: () =>
            apply({
              book: moveSheet(book, index, index - 1),
              sheet: index - 1,
            }),
        },
        {
          label: t("Move right", "Сдвинуть вправо"),
          icon: "forward",
          disabled: index === book.length - 1,
          onSelect: () =>
            apply({
              book: moveSheet(book, index, index + 1),
              sheet: index + 1,
            }),
        },
        "-",
        {
          label: t("Delete sheet", "Удалить лист"),
          icon: "trash",
          danger: true,
          disabled: book.length < 2,
          onSelect: () =>
            apply({
              book: book.filter((_, own) => own !== index),
              sheet: Math.max(0, index - 1),
              selection: select(origin),
            }),
        },
      ];
    const lines = (axis: SheetAxis): readonly MenuEntry[] => [
      {
        label:
          axis === "row"
            ? t("Insert row above", "Вставить строку выше")
            : t("Insert column to the left", "Вставить колонку слева"),
        icon: "plus",
        onSelect: () => run({ kind: "insert", axis, after: false }),
      },
      {
        label:
          axis === "row"
            ? t("Insert row below", "Вставить строку ниже")
            : t("Insert column to the right", "Вставить колонку справа"),
        icon: "plus",
        onSelect: () => run({ kind: "insert", axis, after: true }),
      },
      {
        label:
          axis === "row"
            ? t("Delete row", "Удалить строку")
            : t("Delete column", "Удалить колонку"),
        icon: "trash",
        danger: true,
        onSelect: () => run({ kind: "delete", axis, after: false }),
      },
    ];
    if (kind === "row") return lines("row");
    if (kind === "column")
      return [
        {
          label: t("Sort ascending", "Сортировать по возрастанию"),
          icon: "arrowDown",
          onSelect: () => sort(index, false),
        },
        {
          label: t("Sort descending", "Сортировать по убыванию"),
          icon: "send",
          onSelect: () => sort(index, true),
        },
        "-",
        ...lines("column"),
      ];
    return [
      {
        label: t("Cut", "Вырезать"),
        icon: "section",
        onSelect: () => void useClipboard("cut"),
      },
      {
        label: t("Copy", "Копировать"),
        icon: "copy",
        onSelect: () => void useClipboard("copy"),
      },
      {
        label: t("Paste", "Вставить"),
        icon: "note",
        onSelect: () => void useClipboard("paste"),
      },
      {
        label: t("Clear cells", "Очистить"),
        icon: "close",
        onSelect: () => run({ kind: "clear" }),
      },
      "-",
      ...lines("row"),
      "-",
      ...lines("column"),
    ];
  };

  const refs = draft?.text.startsWith("=")
    ? formulaTokens(draft.text).flatMap(({ ref: found, text }) => {
        if (!found) return [];
        if (
          found.sheet !== null &&
          found.sheet.toLowerCase() !== sheet.name.toLowerCase()
        )
          return [];
        const own = cellBox(
          text.slice(text.lastIndexOf("!") + 1).replaceAll("$", ""),
        );
        return own ? [own] : [];
      })
    : [];
  const area = ghost && {
    from: {
      row: Math.min(box.from.row, ghost.row),
      column: Math.min(box.from.column, ghost.column),
    },
    to: {
      row: Math.max(box.to.row, ghost.row),
      column: Math.max(box.to.column, ghost.column),
    },
  };

  const firstColumn = Math.max(
    0,
    lefts.findIndex((left) => left > view.left + SIDE) - 2,
  );
  let lastColumn = lefts.findIndex((left) => left > view.left + view.width);
  if (lastColumn < 0) lastColumn = columns;
  const across: number[] = [];
  for (
    let column = firstColumn;
    column < Math.min(columns, lastColumn);
    column += 1
  )
    across.push(column);

  const line = (row: number, top: number | null) => (
    <div
      key={row}
      role="row"
      aria-rowindex={row + 1}
      className="gx-sheet-row"
      style={{ top: top ?? undefined, height: ROW }}
    >
      <span
        role="rowheader"
        className="gx-sheet-number"
        data-on={(row >= box.from.row && row <= box.to.row) || undefined}
        style={{ width: SIDE }}
      >
        {row + 1}
      </span>
      {across.map((column) => {
        const name = cellName(row, column);
        const style: CellStyle | undefined = sheet.styles.get(name);
        const result = calc.cell(at, row, column);
        const text = showCell(result, style, locale);
        const { value } = result;
        const align =
          style?.align ??
          (typeof value === "number"
            ? "right"
            : typeof value === "boolean"
              ? "center"
              : "left");
        let end = column + 1;
        if (
          typeof value === "string" &&
          align === "left" &&
          !text.includes("\n")
        ) {
          const need = text.length * 7.6 * scale + 18 * scale;
          while (
            end < columns &&
            lefts[end] - lefts[column] < need &&
            !rawOf(sheet, row, end)
          )
            end += 1;
        }
        const mark = refs.findIndex((own) => inBox(own, row, column));
        return (
          <span
            key={column}
            role="gridcell"
            aria-colindex={column + 1}
            aria-selected={inBox(box, row, column)}
            className="gx-sheet-cell"
            data-align={align}
            data-bold={style?.bold || undefined}
            data-italic={style?.italic || undefined}
            data-fill={style?.fill}
            data-ink={style?.color}
            data-fault={value instanceof SheetFault || undefined}
            data-ghost={(area && inBox(area, row, column)) || undefined}
            data-ref={mark < 0 ? undefined : mark % 4}
            style={{
              left: lefts[column],
              width: lefts[column + 1] - lefts[column],
            }}
          >
            {text && (
              <span
                style={{ width: lefts[end] - lefts[column] - 1 }}
                title={
                  value instanceof SheetFault ? fault(value.code) : undefined
                }
              >
                {text}
              </span>
            )}
          </span>
        );
      })}
    </div>
  );
  const fault = (code: string) =>
    ({
      "#DIV/0!": t("Division by zero", "Деление на ноль"),
      "#NAME?": t("Unknown function or name", "Неизвестная функция или имя"),
      "#REF!": t("The cell no longer exists", "Такой ячейки больше нет"),
      "#VALUE!": t("Text where a number is needed", "Текст вместо числа"),
      "#N/A": t("Nothing found", "Ничего не найдено"),
      "#CYCLE!": t(
        "The formula refers to itself",
        "Формула ссылается сама на себя",
      ),
      "#ERROR!": t("The formula is not finished", "Формула не дописана"),
    })[code] ??
    t("The formula could not be calculated", "Формулу не удалось посчитать");

  const firstRow = Math.max(frozen, frozen + Math.floor(view.top / ROW) - 6);
  const lastRow = Math.min(
    order.length,
    Math.ceil((view.top + view.height) / ROW) + 6,
  );
  const name = cellName(active.row, active.column);
  const raw = rawOf(sheet, active.row, active.column);
  const many = box.from.row !== box.to.row || box.from.column !== box.to.column;
  const totals = many ? summary(book, at, box, (row) => place.has(row)) : null;
  const short = (value: number) =>
    value.toLocaleString(locale, { maximumFractionDigits: 2 });
  const change = (text: string, spot: number | null) => {
    if (!editable) return;
    caret.current = spot;
    setChoice(0);
    setDraft({ text, mode: draft?.mode ?? "type" });
    if (!draft) reveal(active);
  };
  const values = (column: number) => {
    const found = new Map<string, number>();
    for (let row = headRows; row < sheet.rows.length; row += 1) {
      const text = shownText(row, column);
      found.set(text, (found.get(text) ?? 0) + 1);
    }
    return found;
  };
  const inputWidth = Math.max(
    (lefts[active.column + 1] ?? 0) - lefts[active.column],
    Math.min(
      Math.max(120 * scale, view.width - SIDE - 24),
      ((draft?.text
        .split("\n")
        .reduce((most, own) => Math.max(most, own.length), 0) ?? 0) *
        7.8 +
        26) *
        scale,
    ),
  );

  return (
    <div
      ref={root}
      className="gx-book"
      data-live={live || undefined}
      onBlur={(event) => {
        if (
          draft &&
          !(
            event.relatedTarget instanceof Node &&
            root.current?.contains(event.relatedTarget)
          )
        )
          finish();
      }}
    >
      <SheetToolbar
        style={sheet.styles.get(name)}
        frozen={sheet.freeze > 0}
        off={!editable}
        run={run}
      />
      <div className="gx-sheet-bar">
        <input
          className="gx-sheet-name"
          key={boxName(box)}
          defaultValue={
            box.to.row >= MAX_ROWS - 1
              ? `${columnName(box.from.column)}:${columnName(box.to.column)}`
              : box.to.column >= MAX_COLUMNS - 1
                ? `${box.from.row + 1}:${box.to.row + 1}`
                : boxName(box)
          }
          aria-label={t("Go to cell", "Перейти к ячейке")}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            const found = cellBox(event.currentTarget.value.trim());
            if (
              !found ||
              found.to.row >= MAX_ROWS ||
              found.to.column >= MAX_COLUMNS
            )
              return;
            go(select(found.from, found.to), found.from);
            focus();
          }}
        />
        <i aria-hidden="true">fx</i>
        <input
          ref={bar}
          value={draft?.text ?? editText(raw, locale)}
          readOnly={!editable}
          spellCheck={false}
          aria-label={t("Cell content", "Содержимое ячейки")}
          placeholder={t(
            "Text, number or =formula",
            "Текст, число или =формула",
          )}
          onFocus={() =>
            editable &&
            !draft &&
            setDraft({ text: editText(raw, locale), mode: "edit" })
          }
          onChange={(event) =>
            change(event.target.value, event.target.selectionStart)
          }
          onKeyDown={keys}
        />
      </div>
      <div
        ref={scroller}
        className="gx-sheet-scroll"
        role="grid"
        aria-label={label}
        aria-rowcount={order.length}
        aria-colcount={columns}
        aria-readonly={!editable}
        aria-multiselectable
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (!editable) return;
          const keyboard = event.target === field.current && event.button !== 2;
          const frame = scroller.current?.getBoundingClientRect();
          if (keyboard && frame) {
            openMenu(
              { kind: "cell", index: 0 },
              frame.left + lefts[active.column] - view.left,
              frame.top + topOf(active.row) + ROW - view.top,
            );
            return;
          }
          const { zone, ...spot } = spotAt(event as unknown as PointerEvent);
          finish();
          if (!inBox(box, spot.row, spot.column) || zone !== "cell")
            setModel((now) => ({
              ...now,
              selection:
                zone === "cell"
                  ? select(spot)
                  : axisSelection(zone, spot, spot),
            }));
          openMenu(
            { kind: zone, index: zone === "row" ? spot.row : spot.column },
            event.clientX,
            event.clientY,
          );
        }}
      >
        <div
          ref={canvas}
          className="gx-sheet-canvas"
          style={{ width: lefts[columns], height: canvasHeight }}
          onPointerDown={press}
          onPointerMove={slide}
          onPointerUp={release}
          onPointerCancel={release}
          onDoubleClick={(event) => {
            const grip =
              event.target instanceof Element &&
              event.target.closest<HTMLElement>("[data-grip]");
            if (grip && editable) {
              const widths = new Map(sheet.widths);
              widths.delete(Number(grip.dataset.grip));
              apply({
                book: book.map((page, index) =>
                  index === at ? { ...page, widths } : page,
                ),
              });
              return;
            }
            const { zone } = spotAt(event as unknown as PointerEvent);
            if (zone === "cell" && !draft) edit(editText(raw, locale), "edit");
          }}
        >
          <div className="gx-sheet-head" style={{ width: lefts[columns] }}>
            <div role="row" className="gx-sheet-row" style={{ height: HEAD }}>
              <span
                className="gx-sheet-number"
                style={{ width: SIDE }}
                role="presentation"
              />
              {across.map((column) => (
                <span
                  key={column}
                  role="columnheader"
                  aria-colindex={column + 1}
                  className="gx-sheet-letter"
                  data-on={
                    (column >= box.from.column && column <= box.to.column) ||
                    undefined
                  }
                  data-filtered={chosen?.has(column) || undefined}
                  style={{
                    left: lefts[column],
                    width: lefts[column + 1] - lefts[column],
                  }}
                >
                  {columnName(column)}
                  {editable && (
                    <>
                      <button
                        type="button"
                        tabIndex={-1}
                        aria-label={t(
                          `Column ${columnName(column)}: sorting and filter`,
                          `Колонка ${columnName(column)}: сортировка и фильтр`,
                        )}
                        onClick={(event) => {
                          const spot =
                            event.currentTarget.getBoundingClientRect();
                          finish();
                          const own = { row: 0, column };
                          setModel((now) => ({
                            ...now,
                            selection: axisSelection("column", own, own),
                          }));
                          openMenu(
                            { kind: "column", index: column },
                            spot.left,
                            spot.bottom + 4,
                          );
                        }}
                      >
                        <Icon name={chosen?.has(column) ? "filter" : "down"} />
                      </button>
                      <i data-grip={column} />
                    </>
                  )}
                </span>
              ))}
            </div>
            {order.slice(0, frozen).map((row) => line(row, null))}
          </div>
          {order
            .slice(firstRow, lastRow)
            .map((row, index) => line(row, HEAD + (firstRow + index) * ROW))}
          <SelectionFrame
            hidden={covered(box.from.row) && !many}
            left={lefts[box.from.column]}
            right={lefts[Math.min(columns, box.to.column + 1)]}
            top={topOf(near(box.from.row, 0))}
            bottom={
              topOf(near(Math.min(box.to.row, order.at(-1) ?? 0), 0)) + ROW
            }
            handle={
              editable &&
              !draft &&
              box.to.row < MAX_ROWS - 1 &&
              box.to.column < MAX_COLUMNS - 1
            }
          />
          <div role="row" aria-rowindex={active.row + 1}>
            <div role="gridcell" aria-colindex={active.column + 1}>
              <textarea
                ref={field}
                className="gx-sheet-input"
                data-editing={draft ? true : undefined}
                rows={1}
                value={draft?.text ?? ""}
                readOnly={!editable}
                spellCheck={false}
                autoComplete="off"
                aria-label={`${name}${raw ? `: ${shownText(active.row, active.column)}` : ""}`}
                style={{
                  left: lefts[active.column],
                  top: topOf(active.row),
                  width: inputWidth,
                  height: draft
                    ? ROW * Math.min(8, draft.text.split("\n").length)
                    : ROW,
                }}
                onChange={(event) =>
                  change(event.target.value, event.target.selectionStart)
                }
                onKeyDown={keys}
                onCopy={(event) => copy(event, false)}
                onCut={(event) => {
                  if (!draft) copy(event, true);
                }}
                onPaste={(event) => {
                  if (draft) return;
                  event.preventDefault();
                  paste(event.clipboardData.getData("text/plain"));
                }}
              />
            </div>
          </div>
          {offers.length > 0 && (
            <div
              className="gx-sheet-offers"
              role="listbox"
              aria-label={t("Functions", "Функции")}
              style={{
                left: lefts[active.column],
                top: topOf(active.row) + ROW + 4,
              }}
            >
              {offers.map((offer, index) => (
                <button
                  key={offer}
                  type="button"
                  role="option"
                  tabIndex={-1}
                  aria-selected={index === choice}
                  onPointerDown={(event) => event.preventDefault()}
                  onClick={() => accept(offer)}
                >
                  {offer}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      <footer className="gx-sheet-foot">
        <div role="tablist" aria-label={t("Sheets", "Листы")}>
          {book.map((page, index) =>
            renaming === index ? (
              <input
                key="rename"
                autoFocus
                className="gx-sheet-rename"
                defaultValue={page.name}
                maxLength={31}
                aria-label={t("Sheet name", "Название листа")}
                onFocus={(event) => event.target.select()}
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") event.currentTarget.blur();
                  if (event.key === "Escape") setRenaming(null);
                }}
                onBlur={(event) => {
                  setRenaming(null);
                  if (event.target.value.trim())
                    apply({
                      book: renameSheet(book, index, event.target.value),
                    });
                }}
              />
            ) : (
              <button
                key={page.name}
                type="button"
                role="tab"
                aria-selected={index === at}
                onClick={() => index !== at && showSheet(index)}
                onDoubleClick={() => editable && setRenaming(index)}
                onContextMenu={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  if (!editable) return;
                  if (index !== at) showSheet(index);
                  openMenu(
                    { kind: "tab", index },
                    event.clientX,
                    event.clientY,
                  );
                }}
              >
                {page.name}
              </button>
            ),
          )}
        </div>
        {editable && (
          <IconButton
            icon="plus"
            label={t("Add sheet", "Добавить лист")}
            onClick={addSheet}
          />
        )}
        <i />
        {chosen && chosen.size > 0 && (
          <button
            type="button"
            className="gx-sheet-clear"
            onClick={() =>
              setFilters((now) => {
                const next = new Map(now);
                next.delete(sheet.name);
                return next;
              })
            }
          >
            <Icon name="filter" />
            {t(
              `${order.length - headRows} of ${sheet.rows.length - headRows}`,
              `${order.length - headRows} из ${sheet.rows.length - headRows}`,
            )}
            <Icon name="close" />
          </button>
        )}
        {totals && totals.count > 1 && (
          <span className="gx-sheet-sum" role="status">
            {totals.numbers > 1 && (
              <>
                <span>
                  {t("Sum", "Сумма")} <b>{short(totals.sum)}</b>
                </span>
                <span>
                  {t("Average", "Среднее")}{" "}
                  <b>{short(totals.sum / totals.numbers)}</b>
                </span>
              </>
            )}
            <span>
              {t("Count", "Количество")} <b>{totals.count}</b>
            </span>
          </span>
        )}
      </footer>
      <Popover
        handle={menu}
        className="gx-sheet-anchor"
        label={t("Actions", "Действия")}
        trigger={null}
      >
        {(close) => (
          <>
            <MenuItems items={entries()} close={close} />
            {target?.kind === "column" && (
              <ColumnFilter
                key={target.index}
                values={values(target.index)}
                chosen={chosen?.get(target.index) ?? null}
                onChange={(next) => filter(target.index, next)}
              />
            )}
          </>
        )}
      </Popover>
    </div>
  );
}

function SelectionFrame({
  hidden,
  left,
  right,
  top,
  bottom,
  handle,
}: {
  hidden: boolean;
  left: number;
  right: number;
  top: number;
  bottom: number;
  handle: boolean;
}) {
  if (hidden) return null;
  return (
    <div
      className="gx-sheet-frame"
      style={{
        left,
        top,
        width: right - left,
        height: Math.max(0, bottom - top),
      }}
    >
      {handle && <i className="gx-sheet-fill" />}
    </div>
  );
}
