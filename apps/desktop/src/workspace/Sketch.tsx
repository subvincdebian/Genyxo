import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { TurnFile } from "./api";
import { encode } from "./attachments";
import { usePreferences } from "./preferences-context";
import { Button, Dialog, IconButton } from "./ui";
import { commandKey } from "./platform";

type Stroke = Readonly<{
  color: string;
  width: number;
  points: readonly (readonly [number, number])[];
}>;
const size = { width: 1_280, height: 800 };
const colors = ["#1b1b1a", "#e5484d", "#e8912d", "#2f9e63", "#3b7de0"];

function paint(context: CanvasRenderingContext2D, strokes: readonly Stroke[]) {
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, size.width, size.height);
  context.lineCap = "round";
  context.lineJoin = "round";
  for (const { color, width, points } of strokes) {
    context.strokeStyle = color;
    context.lineWidth = width;
    context.beginPath();
    points.forEach(([x, y], index) => {
      const next = points[index + 1] ?? [x, y];
      if (index === 0) context.moveTo(x, y);
      context.quadraticCurveTo(x, y, (x + next[0]) / 2, (y + next[1]) / 2);
    });
    context.stroke();
  }
}

export function Sketch({
  onSave,
  onClose,
}: {
  onSave: (file: TurnFile) => void;
  onClose: () => void;
}) {
  const { t } = usePreferences();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [strokes, setStrokes] = useState<readonly Stroke[]>([]);
  const [undone, setUndone] = useState<readonly Stroke[]>([]);
  const [color, setColor] = useState(colors[0]);
  const names = [
    t("Black", "Чёрный"),
    t("Red", "Красный"),
    t("Orange", "Оранжевый"),
    t("Green", "Зелёный"),
    t("Blue", "Синий"),
  ];
  const drawing = useRef(false);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (context) paint(context, strokes);
  }, [strokes]);

  const place = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return (item: { clientX: number; clientY: number }) =>
      [
        ((item.clientX - rect.left) / rect.width) * size.width,
        ((item.clientY - rect.top) / rect.height) * size.height,
      ] as const;
  };
  const undo = () => {
    const last = strokes.at(-1);
    if (!last) return;
    setStrokes(strokes.slice(0, -1));
    setUndone([...undone, last]);
  };
  const redo = () => {
    const last = undone.at(-1);
    if (!last) return;
    setUndone(undone.slice(0, -1));
    setStrokes([...strokes, last]);
  };

  function save(close: () => void) {
    canvas.current?.toBlob((blob) => {
      if (!blob) return;
      void blob.arrayBuffer().then((buffer) => {
        const bytes = new Uint8Array(buffer);
        onSave({
          name: t("Sketch.png", "Рисунок.png"),
          mime_type: "image/png",
          data: encode(bytes),
          size: bytes.length,
        });
        close();
      });
    }, "image/png");
  }

  return (
    <Dialog
      title={t("Sketch", "Рисунок")}
      className="is-sketch"
      onClose={onClose}
    >
      {(close) => (
        <div
          onKeyDown={(event) => {
            if (!commandKey(event) || event.code !== "KeyZ") return;
            event.preventDefault();
            if (event.shiftKey) redo();
            else undo();
          }}
        >
          <canvas
            ref={canvas}
            className="gx-sketch"
            data-autofocus
            tabIndex={0}
            {...size}
            aria-label={t("Drawing area", "Поле для рисования")}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drawing.current = true;
              const point = place(event)(event);
              setUndone([]);
              setStrokes((items) => [
                ...items,
                { color, width: 5, points: [point] },
              ]);
            }}
            onPointerMove={(event) => {
              if (!drawing.current) return;
              const read = place(event);
              const points = (
                event.nativeEvent.getCoalescedEvents?.() ?? [event.nativeEvent]
              ).map(read);
              setStrokes((items) => {
                const last = items.at(-1);
                return last
                  ? [
                      ...items.slice(0, -1),
                      { ...last, points: [...last.points, ...points] },
                    ]
                  : items;
              });
            }}
            onPointerUp={() => (drawing.current = false)}
            onPointerCancel={() => (drawing.current = false)}
          />
          <footer className="gx-sketch-tools">
            <div role="radiogroup" aria-label={t("Color", "Цвет")}>
              {colors.map((item, index) => (
                <button
                  key={item}
                  type="button"
                  role="radio"
                  className="gx-ink"
                  data-ink={index}
                  aria-checked={item === color}
                  aria-label={names[index]}
                  title={names[index]}
                  onClick={() => setColor(item)}
                />
              ))}
            </div>
            <IconButton
              icon="undo"
              label={t("Undo (Ctrl+Z)", "Отменить (Ctrl+Z)")}
              disabled={!strokes.length}
              onClick={undo}
            />
            <IconButton
              icon="undo"
              className="is-flipped"
              label={t("Redo (Ctrl+Shift+Z)", "Вернуть (Ctrl+Shift+Z)")}
              disabled={!undone.length}
              onClick={redo}
            />
            <span className="gx-grow" />
            <Button
              disabled={!strokes.length}
              onClick={() => {
                setUndone([]);
                setStrokes([]);
              }}
            >
              {t("Clear", "Очистить")}
            </Button>
            <Button
              tone="primary"
              disabled={!strokes.length}
              onClick={() => save(close)}
            >
              {t("Add", "Добавить")}
            </Button>
          </footer>
        </div>
      )}
    </Dialog>
  );
}
