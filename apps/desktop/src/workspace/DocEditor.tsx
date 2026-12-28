import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type Ref,
} from "react";
import { api } from "./api";
import { pictureData } from "./attachments";
import {
  autoFormat,
  blankTable,
  calmState,
  changeTable,
  closestIn,
  DocHistory,
  insertBlock,
  insertInline,
  moveItem,
  nextCell,
  putSnapshot,
  rangeIn,
  readState,
  setAlign,
  setBlock,
  setList,
  takeSnapshot,
  tidy,
  toggleCode,
  type DocState,
} from "./doc-commands";
import {
  documentMarkdown,
  documentNodes,
  imageNode,
  mathNode,
  pageNode,
} from "./doc-dom";
import { DocCard, saveLink, type Card } from "./DocCard";
import { drawMath, pasteContent, tools } from "./doc-tools";
import { DocToolbar, type DocCommand } from "./DocToolbar";
import { openExternal } from "./Markdown";
import { loadMath, watchMath } from "./math-engine";
import { usePreferences } from "./preferences-context";
import { useFeedback } from "./ui";
import { commandKey } from "./platform";

export type DocHandle = Readonly<{
  undo: () => void;
  redo: () => void;
  pull: () => void;
}>;
const simple: Readonly<Partial<Record<DocCommand, string>>> = {
  bold: "bold",
  italic: "italic",
  underline: "underline",
  strike: "strikeThrough",
};

const keys: Readonly<Record<string, DocCommand>> = {
  KeyB: "bold",
  KeyI: "italic",
  KeyU: "underline",
  KeyK: "link",
};

export function DocEditor({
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
  const host = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const history = useRef(new DocHistory());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const spot = useRef<Range | null>(null);
  const started = useRef(false);
  const [state, setState] = useState<DocState>(calmState);
  const [card, setCard] = useState<Card | null>(null);
  const [dropping, setDropping] = useState(false);
  const latest = useRef({ content, onChange, onHistory });
  useLayoutEffect(() => {
    latest.current = { content, onChange, onHistory };
  });

  const tell = useCallback(() => {
    latest.current.onHistory(history.current.canUndo, history.current.canRedo);
  }, []);
  const look = useCallback(() => {
    const root = host.current;
    const next = root && readState(root);
    if (!next) return;
    spot.current = rangeIn(root)?.cloneRange() ?? null;
    root.dataset.blank = String(
      root.children.length < 2 &&
        !root.textContent?.trim() &&
        root.firstElementChild?.tagName === "P",
    );
    setState((now) =>
      JSON.stringify(now) === JSON.stringify(next) ? now : next,
    );
  }, []);
  const commit = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const root = host.current;
    if (!root || root.contentEditable !== "true") return;
    const text = documentMarkdown(root);
    history.current.push(takeSnapshot(root, text));
    if (text !== latest.current.content) latest.current.onChange(text);
    tell();
  }, [tell]);
  const changed = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(commit, 260);
  }, [commit]);
  const pull = useCallback(() => {
    if (timer.current !== undefined) commit();
  }, [commit]);

  useLayoutEffect(() => {
    const root = host.current;
    if (!root) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    const view = scroller.current;
    const low =
      view !== null &&
      view.scrollHeight - view.scrollTop - view.clientHeight < 120;
    root.replaceChildren(...documentNodes(latest.current.content, tools));
    root.dataset.blank = String(!latest.current.content.trim());
    if (live) {
      if (view && low) view.scrollTop = view.scrollHeight;
      return;
    }
    tidy(root);
    const snapshot = takeSnapshot(root, latest.current.content);
    if (started.current) history.current.push(snapshot);
    else history.current.reset(snapshot);
    started.current = true;
    tell();
  }, [epoch, live, tell]);

  useEffect(() => {
    void loadMath();
    const redraw = () => {
      for (const node of host.current?.querySelectorAll<HTMLElement>(
        "[data-tex]",
      ) ?? [])
        drawMath(node.dataset.tex ?? "", node, node.tagName === "DIV");
    };
    return watchMath(redraw);
  }, []);
  useEffect(() => {
    document.addEventListener("selectionchange", look);
    return () => {
      document.removeEventListener("selectionchange", look);
      pull();
    };
  }, [look, pull]);
  useEffect(() => {
    document.execCommand("defaultParagraphSeparator", false, "p");
    document.execCommand("styleWithCSS", false, "false");
  }, [editable]);

  const step = useCallback(
    (forward: boolean) => {
      const root = host.current;
      if (!root) return;
      pull();
      const next = forward ? history.current.redo() : history.current.undo();
      if (!next) return;
      root.focus({ preventScroll: true });
      putSnapshot(root, next);
      latest.current.onChange(next.text);
      setCard(null);
      tell();
      look();
    },
    [look, pull, tell],
  );
  useImperativeHandle(
    ref,
    () => ({ undo: () => step(false), redo: () => step(true), pull }),
    [pull, step],
  );

  const settle = () => {
    const root = host.current;
    if (!root) return;
    tidy(root);
    commit();
    look();
  };
  const ready = () => {
    const root = host.current;
    if (!root) return null;
    if (!rangeIn(root)) {
      root.focus({ preventScroll: true });
      const selection = getSelection();
      if (spot.current && root.contains(spot.current.startContainer)) {
        selection?.removeAllRanges();
        selection?.addRange(spot.current);
      }
    }
    return root;
  };
  const place = (node: Element | Range) => {
    const view = scroller.current;
    const box = node.getBoundingClientRect();
    const frame = view?.getBoundingClientRect();
    return {
      x: Math.max(
        8,
        Math.min(box.left - (frame?.left ?? 0), (frame?.width ?? 400) - 312),
      ),
      y: box.bottom - (frame?.top ?? 0) + (view?.scrollTop ?? 0) + 8,
    };
  };
  const openMath = (node: HTMLElement) =>
    setCard({ kind: "math", node, ...place(node) });

  function run(command: DocCommand) {
    const root = ready();
    if (!root) return;
    pull();
    const native = simple[command];
    if (native) document.execCommand(native);
    else if (command.startsWith("block:"))
      setBlock(root, command.slice(6) as Parameters<typeof setBlock>[1]);
    else if (command.startsWith("align:"))
      setAlign(root, command.slice(6) as Parameters<typeof setAlign>[1]);
    else if (command.startsWith("list:"))
      setList(root, command.slice(5) as Parameters<typeof setList>[1]);
    else if (command.startsWith("table:"))
      changeTable(root, command.slice(6) as Parameters<typeof changeTable>[1]);
    else if (command === "code") toggleCode(root);
    else if (command === "table") insertBlock(root, blankTable());
    else if (command === "rule")
      insertBlock(root, document.createElement("hr"));
    else if (command === "page") insertBlock(root, pageNode());
    else if (command === "image") {
      picker.current?.click();
      return;
    } else if (command === "formula" || command === "formula-line") {
      const node = mathNode("", command === "formula-line", tools);
      if (command === "formula") insertInline(root, node);
      else insertBlock(root, node);
      openMath(node);
    } else if (command === "link") {
      const range = rangeIn(root);
      const node = closestIn(
        root,
        range?.startContainer ?? null,
        "a",
      ) as HTMLAnchorElement | null;
      if (!range) return;
      setCard({
        kind: "link",
        node,
        range: range.cloneRange(),
        ...place(node ?? range),
      });
      return;
    }
    settle();
  }

  async function addPictures(files: Iterable<File>) {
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
        const url = await api.addArtifactImage(data);
        const root = ready();
        if (!root) return;
        insertBlock(
          root,
          imageNode(url, file.name.replace(/\.\w+$/, ""), tools),
        );
        settle();
      } catch (error) {
        report(error);
      }
    }
  }

  function paste(event: ClipboardEvent) {
    const root = host.current;
    const range = root && rangeIn(root);
    if (!root || !range) return;
    event.preventDefault();
    const { clipboardData: data } = event;
    if (data.files.length) return void addPictures([...data.files]);
    if (pasteContent(root, range, data)) settle();
  }

  function press(event: KeyboardEvent<HTMLDivElement>) {
    const root = host.current;
    if (!root || !editable) return;
    const command = commandKey(event);
    const stop = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (command && !event.altKey) {
      if (event.code === "KeyZ") {
        stop();
        step(event.shiftKey);
      } else if (event.code === "KeyY") {
        stop();
        step(true);
      } else {
        const mark = keys[event.code];
        if (!mark || event.shiftKey) return;
        stop();
        run(mark);
      }
      return;
    }
    const range = rangeIn(root);
    const node = range?.startContainer ?? null;
    if (event.key === " " && !event.shiftKey) {
      pull();
      if (autoFormat(root)) {
        stop();
        settle();
      }
    } else if (event.key === "Tab") {
      if (closestIn(root, node, "td,th")) {
        stop();
        nextCell(root, event.shiftKey);
        settle();
      } else if (closestIn(root, node, "pre")) {
        stop();
        document.execCommand("insertText", false, "  ");
      } else if (closestIn(root, node, "li")) {
        stop();
        moveItem(root, !event.shiftKey);
        settle();
      }
    } else if (event.key === "Enter" && !event.shiftKey) {
      if (closestIn(root, node, "pre,td,th")) {
        stop();
        document.execCommand("insertLineBreak");
        return;
      }
      const line = closestIn(root, node, "p");
      if (line?.textContent?.trim() === "---") {
        stop();
        line.replaceChildren(document.createElement("br"));
        insertBlock(root, document.createElement("hr"));
        settle();
        return;
      }
      if (line && /^```\w*$/.test(line.textContent?.trim() ?? "")) {
        stop();
        line.replaceChildren(document.createElement("br"));
        setBlock(root, "pre");
        settle();
        return;
      }
      const item = closestIn(root, node, "li");
      if (item?.dataset.task)
        setTimeout(() => {
          const next = closestIn(
            root,
            rangeIn(root)?.startContainer ?? null,
            "li",
          );
          if (next && next !== item) next.dataset.task = "open";
        });
      const quote = closestIn(root, node, "blockquote");
      if (quote && line && !line.textContent?.trim()) {
        stop();
        quote.after(line);
        if (!quote.childNodes.length) quote.remove();
        const next = document.createRange();
        next.setStart(line, 0);
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(next);
        settle();
      }
    } else if (event.key === "Backspace" && range?.collapsed) {
      const line = closestIn(root, node, "p,h1,h2,h3,h4,h5,h6,li");
      const before = document.createRange();
      if (!line) return;
      before.setStart(line, 0);
      before.setEnd(range.startContainer, range.startOffset);
      if (
        before.toString() ||
        before.cloneContents().querySelector("[data-tex]")
      )
        return;
      if (line.tagName !== "P" && line.tagName !== "LI") {
        stop();
        setBlock(root, "p");
        settle();
      } else if (line.tagName === "LI") {
        stop();
        setList(
          root,
          line.dataset.task
            ? "task"
            : line.parentElement?.tagName === "OL"
              ? "ol"
              : "ul",
        );
        settle();
      }
    }
  }

  function click(event: MouseEvent<HTMLDivElement>) {
    const root = host.current;
    const target = event.target;
    if (!root || !(target instanceof Element)) return;
    const link = target.closest("a");
    if (link) {
      event.preventDefault();
      if (commandKey(event) || !editable) openExternal(link.href);
    }
    if (!editable) return;
    const math = target.closest<HTMLElement>("[data-tex]");
    if (math) return openMath(math);
    const solid = target.closest<HTMLElement>("figure, hr");
    if (solid) {
      const range = document.createRange();
      range.selectNode(solid);
      getSelection()?.removeAllRanges();
      getSelection()?.addRange(range);
      return;
    }
    if (target instanceof HTMLElement && target.dataset.task) {
      const box = target.getBoundingClientRect();
      if (event.clientX < box.left) {
        target.dataset.task = target.dataset.task === "done" ? "open" : "done";
        settle();
      }
    }
  }

  const drop = (event: DragEvent) => {
    const files = [...event.dataTransfer.files];
    if (!files.length) return;
    event.preventDefault();
    event.stopPropagation();
    setDropping(false);
    void addPictures(files);
  };

  return (
    <div
      className="gx-doc"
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
      <div ref={scroller} className="gx-doc-scroll">
        <div
          ref={host}
          className="gx-paper"
          role="textbox"
          aria-multiline="true"
          aria-label={label}
          aria-readonly={!editable}
          contentEditable={editable}
          suppressContentEditableWarning
          spellCheck
          tabIndex={0}
          data-hint={t(
            "Write here or ask Genyxo in the chat",
            "Пишите здесь или попросите Genyxo в чате",
          )}
          onInput={() => {
            const root = host.current;
            if (root) tidy(root);
            changed();
            look();
          }}
          onBeforeInput={(event) => {
            const kind = (event.nativeEvent as InputEvent).inputType;
            if (kind !== "historyUndo" && kind !== "historyRedo") return;
            event.preventDefault();
            step(kind === "historyRedo");
          }}
          onKeyDown={press}
          onPaste={paste}
          onClick={click}
          onBlur={pull}
        />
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
              const root = host.current;
              setCard(null);
              if (!root) return;
              if (card.kind === "math") {
                if (!value.trim()) card.node.remove();
              } else if (value !== "keep") {
                saveLink(card, value);
              }
              settle();
              root.focus({ preventScroll: true });
            }}
          />
        )}
      </div>
      {dropping && (
        <div className="gx-drop">
          {t("Drop an image here", "Отпустите картинку здесь")}
        </div>
      )}
      {editable && <DocToolbar state={state} run={run} />}
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = "";
          void addPictures(files);
        }}
      />
    </div>
  );
}
