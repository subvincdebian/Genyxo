import { useEffect, useState } from "react";
import {
  decodeFocus,
  encodeFocus,
  FOCUS_KEY,
  newClock,
  quietAt,
  tickFocus,
  type FocusSettings,
} from "../native-workspace/wellbeing";

const changed = "genyxo:focus-changed";
const read = () => decodeFocus(localStorage.getItem(FOCUS_KEY));

export function useFocusSettings() {
  const [settings, setSettings] = useState(read);
  useEffect(() => {
    const refresh = () => setSettings(read());
    window.addEventListener(changed, refresh);
    return () => window.removeEventListener(changed, refresh);
  }, []);
  const save = (next: FocusSettings) => {
    const encoded = encodeFocus(next);
    if (!encoded) return;
    localStorage.setItem(FOCUS_KEY, encoded);
    window.dispatchEvent(new Event(changed));
  };
  return [settings, save] as const;
}

export function useBreakReminder(remind: () => void) {
  const [settings] = useFocusSettings();
  useEffect(() => {
    if (!settings.minutes) return;
    const clock = newClock();
    const timer = setInterval(() => {
      const visible =
        document.visibilityState === "visible" && document.hasFocus();
      const now = Date.now();
      if (!visible || quietAt(settings, new Date(now))) {
        clock.elapsed = 0;
        clock.last = null;
        return;
      }
      if (tickFocus(clock, settings, now, visible)) {
        clock.elapsed = 0;
        clock.last = null;
        remind();
      }
    }, 5_000);
    return () => clearInterval(timer);
  }, [remind, settings]);
}
