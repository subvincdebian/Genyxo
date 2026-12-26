import { useEffect, useState, useSyncExternalStore } from "react";
import { CodeBlock } from "./CodeView";
import {
  drawDiagram,
  themeKey,
  toPng,
  watchTheme,
  type Drawing,
} from "./diagram-engine";
import { usePreferences } from "./preferences-context";
import { saveFile } from "./save-file";
import { CopyButton, Dialog, Icon, IconButton } from "./ui";

const STEPS = [0.5, 0.75, 1, 1.5, 2, 3] as const;

function Zoom({ drawing, onClose }: { drawing: Drawing; onClose: () => void }) {
  const { t } = usePreferences();
  const [step, setStep] = useState(2);
  return (
    <Dialog
      title={t("Diagram", "Диаграмма")}
      className="gx-diagram-dialog"
      onClose={onClose}
    >
      {() => (
        <>
          <div className="gx-diagram-canvas" tabIndex={0} data-autofocus>
            <img
              src={drawing.url}
              alt={t("Diagram", "Диаграмма")}
              width={drawing.width * STEPS[step]}
              height={drawing.height * STEPS[step]}
            />
          </div>
          <div className="gx-diagram-zoom">
            <IconButton
              icon="minus"
              label={t("Zoom out", "Уменьшить")}
              disabled={step === 0}
              onClick={() => setStep(step - 1)}
            />
            <span aria-live="polite">{STEPS[step] * 100}%</span>
            <IconButton
              icon="plus"
              label={t("Zoom in", "Увеличить")}
              disabled={step === STEPS.length - 1}
              onClick={() => setStep(step + 1)}
            />
          </div>
        </>
      )}
    </Dialog>
  );
}

export function Diagram({ source, live }: { source: string; live: boolean }) {
  const { t } = usePreferences();
  const theme = useSyncExternalStore(watchTheme, themeKey);
  const [drawing, setDrawing] = useState<Drawing | null>(null);
  const [failed, setFailed] = useState(false);
  const [code, setCode] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  useEffect(() => {
    if (live) return;
    let current = true;
    drawDiagram(source).then(
      (value) => {
        if (!current) return;
        setDrawing(value);
        setFailed(false);
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [live, source, theme]);
  const label = t("Diagram", "Диаграмма");
  if (failed)
    return (
      <CodeBlock
        source={source}
        language="mermaid"
        title={t(
          "Diagram code: it could not be drawn",
          "Код диаграммы: нарисовать не удалось",
        )}
      />
    );
  if (code)
    return (
      <CodeBlock
        source={source}
        language="mermaid"
        title={label}
        tools={
          <IconButton
            icon="image"
            label={t("Show the diagram", "Показать диаграмму")}
            onClick={() => setCode(false)}
          />
        }
      />
    );
  return (
    <figure className="gx-code gx-diagram">
      <figcaption>
        <Icon name="fork" />
        <span>{label}</span>
        {drawing && (
          <>
            <IconButton
              icon="code"
              label={t("Show the code", "Показать код")}
              onClick={() => setCode(true)}
            />
            <IconButton
              icon="download"
              label={t("Save as a picture", "Сохранить картинкой")}
              onClick={() =>
                void toPng(drawing).then(
                  (blob) => saveFile(blob, "genyxo-diagram.png"),
                  () =>
                    saveFile(
                      decodeURIComponent(
                        drawing.url.slice(drawing.url.indexOf(",") + 1),
                      ),
                      "genyxo-diagram.svg",
                    ),
                )
              }
            />
            <CopyButton value={() => source} />
          </>
        )}
      </figcaption>
      {drawing ? (
        <button
          type="button"
          className="gx-diagram-view"
          aria-label={t("Enlarge the diagram", "Увеличить диаграмму")}
          onClick={() => setZoomed(true)}
        >
          <img
            src={drawing.url}
            alt={label}
            width={drawing.width}
            height={drawing.height}
          />
        </button>
      ) : (
        <div className="gx-diagram-wait" role="status">
          {t("Drawing the diagram", "Рисую диаграмму")}
        </div>
      )}
      {zoomed && drawing && (
        <Zoom drawing={drawing} onClose={() => setZoomed(false)} />
      )}
    </figure>
  );
}
