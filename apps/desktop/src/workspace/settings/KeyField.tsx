import { useEffect, useRef, useState } from "react";
import { shortcutBinding } from "@/shared/lib/interaction-settings";
import { usePreferences } from "../preferences-context";
import { keyCaps } from "../shortcuts";
import { Icon } from "../ui";

export function KeyField({
  label,
  binding,
  className = "",
  bare = false,
  empty,
  onRecord,
  onDone,
}: {
  label: string;
  binding: string | null;
  className?: string;
  bare?: boolean;
  empty?: string;
  onRecord: (binding: string, event: KeyboardEvent) => boolean;
  onDone?: () => void;
}) {
  const { t } = usePreferences();
  const [recording, setRecording] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const latest = useRef({ onRecord, onDone });
  useEffect(() => {
    latest.current = { onRecord, onDone };
  });
  useEffect(() => {
    if (!recording) return;
    const stop = () => {
      setRecording(false);
      latest.current.onDone?.();
    };
    const press = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (
        event.repeat ||
        event.isComposing ||
        ["Control", "Meta", "Shift", "Alt"].includes(event.key)
      )
        return;
      if (event.code === "Escape" && !event.shiftKey && !bare) stop();
      else if (latest.current.onRecord(shortcutBinding(event), event)) stop();
    };
    const leave = (event: PointerEvent) => {
      if (
        !(event.target instanceof Node) ||
        !button.current?.contains(event.target)
      )
        stop();
    };
    window.addEventListener("keydown", press, true);
    window.addEventListener("pointerdown", leave, true);
    return () => {
      window.removeEventListener("keydown", press, true);
      window.removeEventListener("pointerdown", leave, true);
    };
  }, [bare, recording]);
  const caps = binding ? keyCaps(binding) : [];
  return (
    <button
      ref={button}
      type="button"
      className={`gx-keys ${className}`}
      data-recording={recording || undefined}
      aria-label={
        binding
          ? t(
              `${label}: ${caps.join("+")}. Change`,
              `${label}: ${caps.join("+")}. Изменить`,
            )
          : empty
            ? empty
            : t(`${label}: add keys`, `${label}: добавить клавиши`)
      }
      title={
        binding || empty || recording ? undefined : t("Add keys", "Добавить клавиши")
      }
      onClick={() => setRecording(!recording)}
    >
      {recording
        ? t("Press the keys", "Нажмите клавиши")
        : binding
          ? caps.map((cap) => <kbd key={cap}>{cap}</kbd>)
          : (empty ?? <Icon name="plus" />)}
    </button>
  );
}
