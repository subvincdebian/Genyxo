"use client";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceDialog, WorkspaceIcon, WorkspaceTooltip } from "@/shared/ui/workspace";

const COLORS = ["#101614", "#ffffff", "#5ee0c4", "#4cc3ff", "#ff7a6b", "#f6d36b"];
const BLANK = { width: 960, height: 560 };
const LONGEST = 1600;

export function SketchDialog({ picture, onClose, onAttach }: { picture?: File; onClose: () => void; onAttach: (file: File) => void }) {
  const { t } = useLanguage();
  const base = useRef<ImageBitmap | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const history = useRef<ImageData[]>([]);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [color, setColor] = useState(picture ? COLORS[4] : COLORS[0]);
  const [size, setSize] = useState(4);
  const [steps, setSteps] = useState(0);

  const paint = (context: CanvasRenderingContext2D) => {
    const { width, height } = context.canvas;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, width, height);
    if (base.current) context.drawImage(base.current, 0, 0, width, height);
  };
  useEffect(() => {
    const context = canvas.current?.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    let current = true;
    if (!picture) paint(context);
    else
      void createImageBitmap(picture).then(
        (image) => {
          if (!current) return;
          const scale = Math.min(1, LONGEST / Math.max(image.width, image.height));
          base.current = image;
          context.canvas.width = Math.round(image.width * scale);
          context.canvas.height = Math.round(image.height * scale);
          context.canvas.style.aspectRatio = `${context.canvas.width} / ${context.canvas.height}`;
          paint(context);
        },
        () => undefined,
      );
    return () => {
      current = false;
    };
  }, [picture]);

  const place = (target: HTMLCanvasElement, x: number, y: number) => {
    const box = target.getBoundingClientRect();
    return { x: ((x - box.left) / box.width) * target.width, y: ((y - box.top) / box.height) * target.height };
  };
  const pen = (target: HTMLCanvasElement) => size * (target.width / BLANK.width);
  const remember = (context: CanvasRenderingContext2D) => {
    history.current = [...history.current.slice(-14), context.getImageData(0, 0, context.canvas.width, context.canvas.height)];
    setSteps(history.current.length);
  };
  const down = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    remember(context);
    last.current = place(event.currentTarget, event.clientX, event.clientY);
    context.beginPath();
    context.arc(last.current.x, last.current.y, pen(event.currentTarget) / 2, 0, Math.PI * 2);
    context.fillStyle = color;
    context.fill();
  };
  const move = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const context = canvas.current?.getContext("2d");
    if (!context || !last.current) return;
      const events = event.nativeEvent.getCoalescedEvents?.() || [event.nativeEvent];
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = color;
    context.lineWidth = pen(event.currentTarget) * (0.7 + (event.pressure || 0.5) * 0.6);
    for (const item of events) {
      const next = place(event.currentTarget, item.clientX, item.clientY);
      context.beginPath();
      context.moveTo(last.current.x, last.current.y);
      context.lineTo(next.x, next.y);
      context.stroke();
      last.current = next;
    }
  };
  const up = () => { last.current = null; };
  const undo = () => {
    const context = canvas.current?.getContext("2d");
    const previous = history.current.pop();
    if (context && previous) context.putImageData(previous, 0, 0);
    setSteps(history.current.length);
  };
  const clear = () => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    remember(context);
    paint(context);
  };
  const attach = () => canvas.current?.toBlob((blob) => { if (blob) onAttach(new File([blob], picture ? picture.name.replace(/\.\w+$/, "") + ".png" : `sketch-${Date.now()}.png`, { type: "image/png" })); }, "image/png");

  return <WorkspaceDialog title={picture ? t("chat.sketch.mark", "Mark up the picture") : t("chat.sketch.title", "Draw a sketch")} onClose={onClose} wide className="gx-sketch-dialog">
    <div className="gx-sketch-tools">
      <div className="gx-sketch-colors" role="radiogroup" aria-label={t("chat.sketch.color", "Pen color")}>
        {COLORS.map((value) => <button key={value} type="button" role="radio" aria-checked={color === value} aria-label={value} style={{ background: value }} onClick={() => setColor(value)} />)}
      </div>
      <label className="gx-sketch-size">{t("chat.sketch.size", "Size")}<input type="range" min={1} max={24} value={size} onChange={(event) => setSize(Number(event.target.value))} /></label>
      <WorkspaceTooltip label={t("chat.sketch.undo", "Undo")} side="bottom"><button type="button" className="ws-icon-btn" aria-label={t("chat.sketch.undo", "Undo")} disabled={!steps} onClick={undo}><WorkspaceIcon name="arrow-left" size={17} /></button></WorkspaceTooltip>
      <WorkspaceTooltip label={t("chat.sketch.clear", "Clear")} side="bottom"><button type="button" className="ws-icon-btn" aria-label={t("chat.sketch.clear", "Clear")} onClick={clear}><WorkspaceIcon name="trash" size={17} /></button></WorkspaceTooltip>
    </div>
    <canvas ref={canvas} className="gx-sketch-canvas" width={BLANK.width} height={BLANK.height} aria-label={t("chat.sketch.surface", "Drawing surface")} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
    <div className="ws-form-actions"><button type="button" className="ws-btn" onClick={onClose}>{t("chat.sketch.cancel", "Cancel")}</button><button type="button" className="ws-btn ws-btn-primary" onClick={attach}>{picture ? t("chat.sketch.save", "Save") : t("chat.sketch.attach", "Attach sketch")}</button></div>
  </WorkspaceDialog>;
}
