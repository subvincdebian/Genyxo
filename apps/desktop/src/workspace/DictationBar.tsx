import { useEffect, useRef } from "react";
import { usePreferences } from "./preferences-context";
import { IconButton, Icon, Menu, Spinner } from "./ui";
import type { Meter, useDictation } from "./use-dictation";

const bars = 48;

export function Waveform({ meter }: { meter: Meter }) {
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const history = Array.from({ length: bars }, () => 0);
    const items = [...(root.current?.children ?? [])] as HTMLElement[];
    const draw = () => {
      history.push(meter());
      history.shift();
      items.forEach((item, index) => {
        item.style.transform = `scaleY(${Math.max(0.1, history[index])})`;
      });
    };
    draw();
    const timer = setInterval(draw, 70);
    return () => clearInterval(timer);
  }, [meter]);
  return (
    <span ref={root} className="gx-wave" aria-hidden="true">
      {Array.from({ length: bars }, (_, index) => (
        <i key={index} />
      ))}
    </span>
  );
}

export function DictationBar({
  dictation,
}: {
  dictation: ReturnType<typeof useDictation>;
}) {
  const { t } = usePreferences();
  const { state, seconds, quiet, devices } = dictation;
  const root = useRef<HTMLDivElement>(null);
  const cancel = useRef(dictation.cancel);
  useEffect(() => {
    cancel.current = dictation.cancel;
  });
  useEffect(() => {
    root.current?.focus();
  }, []);
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div
      ref={root}
      className="gx-dictation"
      role="group"
      tabIndex={-1}
      aria-label={t("Dictation", "Диктовка")}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          cancel.current();
        } else if (event.key === "Enter" && event.target === root.current) {
          event.preventDefault();
          dictation.finish();
        }
      }}
    >
      <IconButton
        icon="close"
        label={t("Cancel dictation (Esc)", "Отменить диктовку (Esc)")}
        onClick={dictation.cancel}
      />
      {state === "recording" ? (
        <>
          <Waveform meter={dictation.meter} />
          <time>{time}</time>
        </>
      ) : (
        <span className="gx-dictation-status" role="status">
          {state === "working"
            ? t("Turning speech into text", "Превращаю речь в текст")
            : t("Turning on the microphone", "Включаю микрофон")}
        </span>
      )}
      {devices.length > 1 && state === "recording" && (
        <Menu
          className="gx-icon-button"
          label={t("Choose microphone", "Выбрать микрофон")}
          trigger={<Icon name="mic" />}
          items={devices.map((device) => ({
            label: device.label,
            checked: device.active,
            onSelect: () => dictation.choose(device.id),
          }))}
        />
      )}
      <button
        type="button"
        className="gx-send"
        aria-label={t("Finish dictation (Enter)", "Закончить диктовку (Enter)")}
        title={t("Finish dictation (Enter)", "Закончить диктовку (Enter)")}
        disabled={state !== "recording"}
        onClick={dictation.finish}
      >
        {state === "recording" ? <Icon name="check" /> : <Spinner />}
      </button>
      {quiet && state === "recording" && (
        <p role="status">
          {devices.length > 1
            ? t(
                "This microphone is silent. Choose another one with the microphone button.",
                "Этот микрофон молчит. Выберите другой кнопкой с микрофоном.",
              )
            : t(
                "The microphone is silent. Check that it is not muted.",
                "Микрофон молчит. Проверьте, не выключен ли звук на нём.",
              )}
        </p>
      )}
    </div>
  );
}
