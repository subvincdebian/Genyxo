import "./screen-picker.css";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { ScreenSource } from "./account-records";
import { api, type TurnFile } from "./api";
import { isMac } from "./platform";
import { usePreferences } from "./preferences-context";
import { Button, Dialog, Icon, Loading, Problem, Spinner } from "./ui";

type Area = Readonly<{ x: number; y: number; width: number; height: number }>;
const EDGE = 1_600;
const WEIGHT = 700_000;
const LEAST = 0.02;
const everything: Area = { x: 0, y: 0, width: 1, height: 1 };

let line: Promise<unknown> = Promise.resolve();
const inTurn = <T,>(work: () => Promise<T>): Promise<T> => {
  const next = line.then(work, work);
  line = next.catch(() => {});
  return next;
};

function paint(canvas: HTMLCanvasElement, picture: ImageData) {
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext("2d")?.putImageData(picture, 0, 0);
}

function toFile(source: HTMLCanvasElement, area: Area, name: string): TurnFile {
  const width = Math.max(1, Math.round(source.width * area.width));
  const height = Math.max(1, Math.round(source.height * area.height));
  let edge = EDGE;
  for (;;) {
    const scale = Math.min(1, edge / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const paper = canvas.getContext("2d");
    if (!paper) throw new Error("canvas");
    paper.imageSmoothingQuality = "high";
    paper.drawImage(
      source,
      source.width * area.x,
      source.height * area.y,
      width,
      height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    for (const quality of [0.86, 0.7, 0.55]) {
      const data = canvas.toDataURL("image/jpeg", quality).split(",")[1] ?? "";
      const size = Math.floor((data.length * 3) / 4);
      if (size <= WEIGHT || (edge < 500 && quality === 0.55))
        return { name, mime_type: "image/jpeg", data, size };
    }
    edge *= 0.75;
  }
}

export function pictureFile(picture: ImageData, name: string): TurnFile {
  const canvas = document.createElement("canvas");
  paint(canvas, picture);
  return toFile(canvas, everything, name);
}

function Thumb({
  source,
  title,
  onPick,
}: {
  source: ScreenSource;
  title: string;
  onPick: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  useEffect(() => {
    let current = true;
    void inTurn(async () => {
      if (!current) return;
      const picture = await api.screenPicture(source.id, true);
      if (!current || !canvas.current) return;
      paint(canvas.current, picture);
      setState("ready");
    }).catch(() => current && setState("failed"));
    return () => {
      current = false;
    };
  }, [source.id]);
  return (
    <button type="button" className="gx-shot" onClick={onPick}>
      <span data-state={state}>
        <canvas ref={canvas} />
        {state === "failed" && <Icon name="computer" />}
      </span>
      <b title={title}>{title}</b>
    </button>
  );
}

function Frame({
  picture,
  name,
  sending,
  onBack,
  onDone,
}: {
  picture: ImageData;
  name: string;
  sending: boolean;
  onBack: () => void;
  onDone: (file: TurnFile) => void;
}) {
  const { t } = usePreferences();
  const canvas = useRef<HTMLCanvasElement>(null);
  const from = useRef<{ x: number; y: number } | null>(null);
  const [area, setArea] = useState(everything);
  useEffect(() => {
    if (canvas.current) paint(canvas.current, picture);
  }, [picture]);
  const whole = area.width === 1 && area.height === 1;
  const point = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const part = (value: number) => Math.min(1, Math.max(0, value));
    return {
      x: part((event.clientX - box.left) / box.width),
      y: part((event.clientY - box.top) / box.height),
    };
  };
  const end = () => {
    if (!from.current) return;
    from.current = null;
    setArea((now) =>
      now.width < LEAST || now.height < LEAST ? everything : now,
    );
  };
  return (
    <>
      <p className="gx-shot-note">
        {t(
          "Drag over the picture to keep only a part of it.",
          "Выделите мышью часть снимка, если нужен не весь.",
        )}
      </p>
      <div className="gx-shot-stage">
        <div
          className="gx-shot-frame"
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            const at = point(event);
            from.current = at;
            setArea({ ...at, width: 0, height: 0 });
          }}
          onPointerMove={(event) => {
            const start = from.current;
            if (!start) return;
            const at = point(event);
            setArea({
              x: Math.min(start.x, at.x),
              y: Math.min(start.y, at.y),
              width: Math.abs(at.x - start.x),
              height: Math.abs(at.y - start.y),
            });
          }}
          onPointerUp={end}
          onPointerCancel={end}
        >
          <canvas ref={canvas} role="img" aria-label={name} />
          {!whole && (
            <i
              style={{
                left: `${area.x * 100}%`,
                top: `${area.y * 100}%`,
                width: `${area.width * 100}%`,
                height: `${area.height * 100}%`,
              }}
            />
          )}
        </div>
      </div>
      <footer className="gx-dialog-actions">
        <Button icon="back" onClick={onBack}>
          {t("Another picture", "Другой снимок")}
        </Button>
        {!whole && (
          <Button onClick={() => setArea(everything)}>
            {t("Whole picture", "Весь снимок")}
          </Button>
        )}
        <Button
          tone="primary"
          data-autofocus
          onClick={() =>
            canvas.current &&
            onDone(toFile(canvas.current, area, `${name}.jpg`))
          }
        >
          {sending ? t("Send", "Отправить") : t("Attach", "Прикрепить")}
        </Button>
      </footer>
    </>
  );
}

export function ScreenPicker({
  onSave,
  onSkip,
  onClose,
}: {
  onSave: (file: TurnFile) => void;
  onSkip?: () => void;
  onClose: () => void;
}) {
  const { t, explain } = usePreferences();
  const [sources, setSources] = useState<readonly ScreenSource[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [round, setRound] = useState(0);
  const [taking, setTaking] = useState<ScreenSource | null>(null);
  const [picture, setPicture] = useState<{
    image: ImageData;
    name: string;
  } | null>(null);
  useEffect(() => {
    let current = true;
    api.screenSources().then(
      (list) => current && setSources(list),
      (reason: unknown) => current && setError(reason),
    );
    return () => {
      current = false;
    };
  }, [round]);
  const refresh = () => {
    setSources(null);
    setError(null);
    setRound((value) => value + 1);
  };
  const titleOf = ({ kind, title }: ScreenSource) =>
    kind === "screen" ? t(`Screen ${title}`, `Экран ${title}`) : title;
  async function take(source: ScreenSource) {
    setTaking(source);
    try {
      const image = await inTurn(() => api.screenPicture(source.id, false));
      setPicture({
        image,
        name:
          titleOf(source)
            .replace(/[\\/:*?"<>|]/g, " ")
            .trim()
            .slice(0, 60) || t("Screen", "Экран"),
      });
    } catch (reason) {
      setError(reason);
    } finally {
      setTaking(null);
    }
  }
  const groups = [
    ["screen", t("Whole screen", "Экран целиком")],
    ["window", t("Windows", "Окна")],
  ] as const;
  return (
    <Dialog
      title={
        picture
          ? t("Check the picture", "Проверьте снимок")
          : t("What to show?", "Что показать?")
      }
      className="is-shots"
      onClose={onClose}
    >
      {(close) =>
        picture ? (
          <Frame
            picture={picture.image}
            name={picture.name}
            sending={Boolean(onSkip)}
            onBack={() => {
              setPicture(null);
              refresh();
            }}
            onDone={(file) => {
              onSave(file);
              close();
            }}
          />
        ) : (
          <>
            {error !== null ? (
              <Problem
                text={
                  isMac
                    ? t(
                        "Allow Genyxo in System Settings → Privacy & Security → Screen & System Audio Recording, then restart Genyxo.",
                        "Разрешите Genyxo в «Настройки → Конфиденциальность и безопасность → Запись экрана и системного звука» и перезапустите Genyxo.",
                      )
                    : explain(error)
                }
                onRetry={refresh}
              />
            ) : sources === null ? (
              <Loading rows={6} />
            ) : (
              <div className="gx-shots" aria-busy={taking !== null}>
                {groups.map(([kind, label]) => {
                  const list = sources.filter((item) => item.kind === kind);
                  return list.length ? (
                    <section key={kind}>
                      <h3>{label}</h3>
                      <div>
                        {list.map((source) => (
                          <Thumb
                            key={source.id}
                            source={source}
                            title={titleOf(source)}
                            onPick={() => void take(source)}
                          />
                        ))}
                      </div>
                    </section>
                  ) : null;
                })}
              </div>
            )}
            <footer className="gx-dialog-actions">
              <p>
                {taking ? (
                  <>
                    <Spinner /> {t("Taking the picture", "Делаю снимок")}
                  </>
                ) : (
                  t(
                    "Nothing is sent until you confirm.",
                    "Ничего не отправится, пока вы не подтвердите.",
                  )
                )}
              </p>
              {onSkip && (
                <Button
                  onClick={() => {
                    onSkip();
                    close();
                  }}
                >
                  {t("Send without a picture", "Отправить без снимка")}
                </Button>
              )}
            </footer>
          </>
        )
      }
    </Dialog>
  );
}
