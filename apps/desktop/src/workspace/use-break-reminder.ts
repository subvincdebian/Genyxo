import { useEffect, useState } from "react";
import { ownSettings, withinSpans } from "./own-settings";
import { addActive, addBreak } from "./time-log";
import {
  decodeFocus,
  encodeFocus,
  FOCUS_KEY,
  newClock,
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
    const awake = { ...settings, quiet: false };
    const clock = newClock();
    const timer = setInterval(() => {
      const visible =
        document.visibilityState === "visible" && document.hasFocus();
      const now = Date.now();
      if (visible) addActive(5, new Date(now));
      if (
        !visible ||
        (settings.quiet && withinSpans(ownSettings().quietSpans, new Date(now)))
      ) {
        clock.elapsed = 0;
        clock.last = null;
        return;
      }
      if (tickFocus(clock, awake, now, visible)) {
        clock.elapsed = 0;
        clock.last = null;
        addBreak(new Date(now));
        remind();
      }
    }, 5_000);
    return () => clearInterval(timer);
  }, [remind, settings]);
}
