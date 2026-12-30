import { useEffect, useRef, useState } from "react";
import {
  type MarkCall,
  type MarkState,
  type MarkWords,
  type Tool,
} from "../page/mark-types";
import { browserApi } from "./browser-api";
import { browserStore } from "./browser-instance";
import { markFiles, readParts } from "./browser-marks";
import { useMicrophoneProblem } from "./microphone-problem";
import { usePreferences } from "./preferences-context";
import { signal } from "./signals";
import { calm } from "./theme";
import {
  Button,
  Icon,
  IconButton,
  Popover,
  useFeedback,
  type IconName,
} from "./ui";
import { useDictation } from "./use-dictation";

const colours = [
  "#ff453a",
  "#ff9f0a",
  "#ffd60a",
  "#30d158",
  "#0a84ff",
  "#bf5af2",
  "#ffffff",
  "#111111",
] as const;
const widths = [2, 3, 5, 8] as const;
const shapes = ["line", "arrow", "rect", "oval", "step"] as const;
type Shape = (typeof shapes)[number];
const icons: Readonly<Record<Tool, IconName>> = {
  pick: "cursor",
  pen: "pencil",
  line: "slash",
  arrow: "arrow",
  rect: "square",
  oval: "oval",
  step: "step",
  text: "letters",
};
const isShape = (tool: Tool): tool is Shape =>
  shapes.some((shape) => shape === tool);
const nothing: MarkState = {
  on: false,
  turn: 0,
  tool: "pick",
  count: 0,
  undo: false,
  redo: false,
  wish: null,
};

function useWords(): MarkWords {
  const { t } = usePreferences();
  const words: MarkWords = {
    hint: t(
      "Click an element or drag over an area. Hold Space to use the page.",
      "Нажмите на элемент или выделите область. Удерживайте пробел, чтобы работать со страницей.",
    ),
    comment: t("Comment", "Комментарий"),
    what: t("What should change?", "Что изменить?"),
    done: t("Done", "Готово"),
    remove: t("Delete", "Удалить"),
    dictate: t("Dictate", "Диктовать"),
    styles: t("Styles", "Стили"),
    area: t("Area", "Область"),
    step: t("Point", "Точка"),
    element: t("Element", "Элемент"),
    text: t("Text", "Текст"),
    colour: t("Color", "Цвет"),
    fontSize: t("Size", "Размер"),
    weight: t("Weight", "Жирность"),
    font: t("Font", "Шрифт"),
    align: t("Align", "Выравнивание"),
    fill: t("Fill", "Заливка"),
    background: t("Background", "Фон"),
    opacity: t("Opacity", "Непрозрачность"),
    border: t("Border", "Рамка"),
    thickness: t("Thickness", "Толщина"),
    radius: t("Radius", "Скругление"),
    size: t("Size", "Размер"),
    width: t("Width", "Ширина"),
    height: t("Height", "Высота"),
    linked: t("Keep proportions", "Сохранять пропорции"),
    padding: t("Padding", "Отступ внутри"),
    margin: t("Margin", "Отступ снаружи"),
    top: t("Top", "Сверху"),
    right: t("Right", "Справа"),
    bottom: t("Bottom", "Снизу"),
    left: t("Left", "Слева"),
    layout: t("Layout", "Расположение"),
    direction: t("Direction", "Направление"),
    distribution: t("Distribution", "Распределение"),
    alignment: t("Alignment", "По поперечной оси"),
    gap: t("Gap", "Промежуток"),
    none: t("None", "Нет"),
    row: t("Row", "В ряд"),
    column: t("Column", "В столбик"),
    start: t("Start", "В начале"),
    center: t("Center", "По центру"),
    end: t("End", "В конце"),
    between: t("Spread out", "По краям"),
    stretch: t("Stretch", "Растянуть"),
    justify: t("Justify", "По ширине"),
    resize: t("Resize", "Изменить размер"),
    type: t("Text on the page", "Текст на странице"),
  };
  return words;
}

export function MarksBar({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, explain } = usePreferences();
  const { notify } = useFeedback();
  const [state, setState] = useState(nothing);
  const [shape, setShape] = useState<Shape>("arrow");
  const [colour, setColour] = useState<string>(colours[0]);
  const [width, setWidth] = useState<number>(widths[1]);
  const [hidden, setHidden] = useState(false);
  const [sending, setSending] = useState(false);
  const problem = useMicrophoneProblem();
  const dictation = useDictation({
    onText: (text) => ask({ do: "say", text }),
    onError: (reason) => notify(problem(reason), { tone: "error" }),
  });
  const words = useWords();
  const ask = (call: MarkCall) =>
    void browserApi.mark(id, call).catch(() => {});

  async function send() {
    if (sending) return;
    setSending(true);
    try {
      const { pack, parts } = await browserApi.pack(id);
      if (!pack.marks.length) return;
      const picture = await browserApi.picture(id, true);
      const files = markFiles(pack, readParts(parts), picture, {
        picture: t("Page picture", "Снимок"),
        list: t("Page marks", "Пометки"),
      });
      signal("browser-marks", JSON.stringify(files));
      onClose();
    } catch (error) {
      notify(explain(error), { tone: "error" });
    } finally {
      setSending(false);
    }
  }

  const live = useRef({ words, colour, width, send, onClose, dictation });
  useEffect(() => {
    live.current = { words, colour, width, send, onClose, dictation };
  });
  useEffect(() => {
    let over = false;
    const begin = async () => {
      const { words: names, colour: ink, width: line } = live.current;
      await browserApi.mark(id, { do: "on", words: names, calm: calm() });
      await browserApi.mark(id, { do: "ink", colour: ink, width: line });
    };
    const run = async () => {
      let since = -1;
      let misses = 0;
      await begin();
      while (!over) {
        const next = await browserApi.marks(id, since).catch(() => null);
        if (over) return;
        if (!next?.on) {
          misses = browserStore.get(id).loading ? 0 : misses + 1;
          if (misses > 20) throw new Error("marks");
          await new Promise((done) => setTimeout(done, 250));
          if (over || browserStore.get(id).loading) continue;
          await begin().catch(() => {});
          since = -1;
          continue;
        }
        misses = 0;
        since = next.turn;
        setState(next);
        const { dictation: voice } = live.current;
        if (next.wish === "send") void live.current.send();
        else if (next.wish === "close") live.current.onClose();
        else if (next.wish === "dictate") {
          if (voice.state === "recording") voice.finish();
          else if (voice.state === "idle") voice.start();
        }
      }
    };
    void run().catch((error: unknown) => {
      if (over) return;
      live.current.onClose();
      notify(
        error === "closed"
          ? t(
              "Genyxo does not work on this site: it keeps money or passwords.",
              "Genyxo не работает на этом сайте: здесь деньги или пароли.",
            )
          : t(
              "Marks cannot be placed on this page.",
              "На этой странице нельзя ставить пометки.",
            ),
        { tone: "error" },
      );
    });
    void browserApi.go(id, { step: "focus" }).catch(() => {});
    return () => {
      over = true;
      void browserApi.mark(id, { do: "off" }).catch(() => {});
    };
  }, [id, notify, t]);

  const use = (tool: Tool) => {
    setState((now) => ({ ...now, tool }));
    ask({ do: "tool", tool });
    void browserApi.go(id, { step: "focus" }).catch(() => {});
  };
  const dye = (next: string, line: number) => {
    setColour(next);
    setWidth(line);
    ask({ do: "ink", colour: next, width: line });
  };
  const inks: Readonly<Record<(typeof colours)[number], string>> = {
    "#ff453a": t("Red", "Красный"),
    "#ff9f0a": t("Orange", "Оранжевый"),
    "#ffd60a": t("Yellow", "Жёлтый"),
    "#30d158": t("Green", "Зелёный"),
    "#0a84ff": t("Blue", "Синий"),
    "#bf5af2": t("Purple", "Фиолетовый"),
    "#ffffff": t("White", "Белый"),
    "#111111": t("Black", "Чёрный"),
  };
  const names: Readonly<Record<Tool, string>> = {
    pick: t("Element or area", "Элемент или область"),
    pen: t("Draw", "Рисовать"),
    line: t("Line", "Линия"),
    arrow: t("Arrow", "Стрелка"),
    rect: t("Rectangle", "Прямоугольник"),
    oval: t("Oval", "Овал"),
    step: t("Numbered point", "Точка с номером"),
    text: t("Text", "Текст"),
  };
  const tool = (name: Tool) => (
    <IconButton
      icon={icons[name]}
      label={names[name]}
      aria-pressed={state.tool === name}
      onClick={() => use(name)}
    />
  );
  const original = (on: boolean) => ask({ do: "before", on });
  const listening = dictation.state === "recording";
  return (
    <div
      className="gx-marks"
      role="toolbar"
      aria-label={t("Page marks", "Пометки")}
    >
      {tool("pick")}
      {tool("pen")}
      <Popover
        className="gx-icon-button gx-marks-shape"
        popupClassName="gx-marks-popup"
        label={t("Shapes", "Фигуры")}
        trigger={
          <>
            <Icon name={icons[isShape(state.tool) ? state.tool : shape]} />
            <i data-on={isShape(state.tool) || undefined} />
          </>
        }
      >
        {(close) =>
          shapes.map((name) => (
            <button
              key={name}
              type="button"
              className="gx-item"
              role="menuitemradio"
              aria-checked={state.tool === name}
              data-item
              onClick={() => {
                close();
                setShape(name);
                use(name);
              }}
            >
              <Icon name={icons[name]} />
              <span className="gx-item-label">{names[name]}</span>
              {state.tool === name && <Icon name="check" />}
            </button>
          ))
        }
      </Popover>
      {tool("text")}
      <Popover
        role="dialog"
        className="gx-icon-button"
        popupClassName="gx-marks-popup is-ink"
        label={t("Color and thickness", "Цвет и толщина")}
        trigger={
          <i className="gx-marks-dot" style={{ backgroundColor: colour }} />
        }
      >
        {() => (
          <>
            <div
              className="gx-marks-inks"
              role="radiogroup"
              aria-label={t("Color", "Цвет")}
            >
              {colours.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={value === colour}
                  aria-label={inks[value]}
                  onClick={() => dye(value, width)}
                >
                  <i
                    className="gx-marks-dot"
                    style={{ backgroundColor: value }}
                  />
                </button>
              ))}
            </div>
            <div
              className="gx-marks-inks"
              role="radiogroup"
              aria-label={t("Thickness", "Толщина")}
            >
              {widths.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={value === width}
                  aria-label={`${value} px`}
                  onClick={() => dye(colour, value)}
                >
                  <i className="gx-marks-line" style={{ height: value }} />
                </button>
              ))}
            </div>
          </>
        )}
      </Popover>
      <span className="gx-marks-rule" />
      <IconButton
        icon="undo"
        label={t("Undo", "Отменить")}
        disabled={!state.undo}
        onClick={() => ask({ do: "undo" })}
      />
      <IconButton
        icon="redo"
        label={t("Redo", "Повторить")}
        disabled={!state.redo}
        onClick={() => ask({ do: "redo" })}
      />
      <IconButton
        icon={hidden ? "eyeOff" : "eye"}
        label={
          hidden
            ? t("Show marks", "Показать пометки")
            : t("Hide marks", "Скрыть пометки")
        }
        aria-pressed={hidden}
        disabled={!state.count}
        onClick={() => {
          setHidden(!hidden);
          ask({ do: "hide", on: !hidden });
        }}
      />
      <IconButton
        icon="split"
        label={t(
          "Hold to see the original page",
          "Удерживайте, чтобы увидеть исходную страницу",
        )}
        disabled={!state.count}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          original(true);
        }}
        onPointerUp={() => original(false)}
        onPointerCancel={() => original(false)}
        onKeyDown={(event) => {
          if (event.key !== " " || event.repeat) return;
          event.preventDefault();
          original(true);
        }}
        onKeyUp={(event) => event.key === " " && original(false)}
        onBlur={() => original(false)}
      />
      <IconButton
        icon="trash"
        label={t("Delete all marks", "Удалить все пометки")}
        disabled={!state.count}
        onClick={() => ask({ do: "clear" })}
      />
      <span className="gx-grow" role="status">
        {listening && (
          <button
            type="button"
            className="gx-marks-voice"
            onClick={() => dictation.finish()}
          >
            <i />
            {t(
              "Listening. Press to finish",
              "Слушаю. Нажмите, чтобы закончить",
            )}
          </button>
        )}
      </span>
      <Button
        tone="primary"
        busy={sending}
        disabled={!state.count}
        onClick={() => void send()}
      >
        {t("To chat", "В чат")}
      </Button>
      <IconButton
        icon="close"
        label={t("Finish marking", "Закончить пометки")}
        onClick={onClose}
      />
    </div>
  );
}
