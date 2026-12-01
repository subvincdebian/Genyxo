"use client";
import { useEffect, useSyncExternalStore } from "react";
import { useLanguage } from "@/shared/i18n";
import { getSoundEnabled, playSound, setSoundEnabled, subscribeSound } from "@/shared/lib/ui-sound";

// Sound switch for the landing page, plus quiet hover and press sounds on its
// links and buttons while sound is on.
export function HomeSoundToggle() {
  const { t } = useLanguage();
  const on = useSyncExternalStore(subscribeSound, getSoundEnabled, () => false);

  useEffect(() => {
    if (!on) return;
    const page = document.querySelector<HTMLElement>(".gx-home");
    if (!page) return;
    const fine = matchMedia("(hover: hover) and (pointer: fine)");
    const control = (target: EventTarget | null) => (target as HTMLElement | null)?.closest?.<HTMLElement>("a, button, [role='button']") ?? null;
    let hovered: HTMLElement | null = null;
    const over = (event: PointerEvent) => {
      const element = control(event.target);
      if (element === hovered) return;
      hovered = element;
      // The workspace preview has its own sounds.
      if (element && fine.matches && !element.closest(".gxd, .gx-sound")) playSound("hover");
    };
    const press = (event: PointerEvent) => {
      const element = control(event.target);
      if (element && !element.closest(".gxd, .gx-sound")) playSound("tick");
    };
    page.addEventListener("pointerover", over, { passive: true });
    page.addEventListener("pointerdown", press, { passive: true });
    return () => { page.removeEventListener("pointerover", over); page.removeEventListener("pointerdown", press); };
  }, [on]);

  const label = on ? t("landing.sound_off", "Turn sound off") : t("landing.sound_on", "Turn sound on");
  return <button type="button" className={`gx-sound${on ? " is-on" : ""}`} aria-pressed={on} aria-label={label} title={label} onClick={() => setSoundEnabled(!on)}>
    <span className="gx-sound-bars" aria-hidden="true"><i /><i /><i /><i /></span>
    <span className="gx-sound-label">{t("landing.sound", "Sound")}</span>
  </button>;
}
