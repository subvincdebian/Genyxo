"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { bindGestures } from "@/shared/lib/sheet-gestures";
import { useLanguage } from "@/shared/i18n";
import { prefersReducedMotion } from "@/shared/lib/motion";
import styles from "./account-dropdown.module.css";

type Props = {
  trigger: HTMLElement;
  keyboard: boolean;
  label: string;
  page: string;
  onClose: () => void;
  onBack?: () => void;
  children: ReactNode;
};

export function AccountPanel({
  trigger,
  keyboard,
  label,
  page,
  onClose,
  onBack,
  children,
}: Props) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDialogElement>(null);
  const dismiss = useRef(onClose);
  const back = useRef(onBack);
  useLayoutEffect(() => {
    back.current = onBack;
  }, [onBack]);
  useLayoutEffect(() => {
    const panel = ref.current!;
    const media = matchMedia("(max-width: 700px)");
    const nav = trigger.closest(".navbar, .header-right, header");
    const position = () => {
      if (media.matches) return;
      const rect = trigger.getBoundingClientRect();
      const bar = nav?.getBoundingClientRect();
      const top = bar && bar.height < 150 ? bar.top : rect.top;
      const bottom = bar && bar.height < 150 ? bar.bottom : rect.bottom;
      const above = top > innerHeight - bottom && bottom + 390 > innerHeight;
      panel.style.left =
        Math.max(
          12,
          Math.min(
            rect.right - panel.offsetWidth,
            innerWidth - panel.offsetWidth - 12,
          ),
        ) + "px";
      panel.style.top = above ? "auto" : bottom + 12 + "px";
      panel.style.bottom = above ? innerHeight - top + 12 + "px" : "auto";
      panel.style.maxHeight =
        Math.max(100, (above ? top : innerHeight - bottom) - 24) + "px";
      panel.style.transformOrigin = above ? "bottom left" : "top right";
    };
    let closeTimer = 0;
    let gestures: ReturnType<typeof bindGestures> | undefined;
    const setup = () => {
      clearTimeout(closeTimer);
      delete panel.dataset.leaving;
      gestures?.dispose();
      if (panel.open) panel.close();
      panel.removeAttribute("style");
      if (media.matches) {
        panel.showModal();
        gestures = bindGestures(panel, styles.grip, onClose);
        dismiss.current = gestures.dismiss;
      } else {
        panel.show();
        position();
        dismiss.current = () => {
          if (prefersReducedMotion()) return onClose();
          if (panel.dataset.leaving) return;
          panel.dataset.leaving = "true";
          closeTimer = window.setTimeout(onClose, 140);
        };
      }
      panel
        .querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus({ preventScroll: true });
    };
    let origin: { x: number; y: number } | undefined;
    const start = (event: TouchEvent) => {
      const point = event.touches[0];
      origin =
        media.matches &&
        back.current &&
        event.touches.length === 1 &&
        point.clientX > 18
          ? { x: point.clientX, y: point.clientY }
          : undefined;
    };
    const end = (event: TouchEvent) => {
      const point = event.changedTouches[0];
      if (!origin || !point || panel.dataset.dragging) return;
      const dx = point.clientX - origin.x,
        dy = point.clientY - origin.y;
      origin = undefined;
      if (dx > 60 && dx > Math.abs(dy) * 2) {
        if (event.cancelable) event.preventDefault();
        back.current?.();
      }
    };
    panel.addEventListener("touchstart", start, { passive: true });
    panel.addEventListener("touchend", end, { passive: false });
    const outside = (event: PointerEvent) => {
      delete panel.dataset.keyboard;
      if (
        !media.matches &&
        event.target instanceof Node &&
        !panel.contains(event.target) &&
        !trigger.contains(event.target)
      )
        dismiss.current();
    };
    const keys = (event: KeyboardEvent) => {
      panel.dataset.keyboard = "true";
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        (back.current ?? dismiss.current)();
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End", "Tab"].includes(event.key))
        return;
      if (event.key === "Tab" && !media.matches) {
        onClose();
        return;
      }
      const items = Array.from(
        panel.querySelectorAll<HTMLElement>(
          event.key === "Tab"
            ? "button:not(:disabled),a[href]"
            : '[role^="menuitem"]:not(:disabled)',
        ),
      ).filter((item) => item.getClientRects().length);
      const i = items.indexOf(document.activeElement as HTMLElement);
      const delta =
        event.key === "ArrowUp" || (event.key === "Tab" && event.shiftKey)
          ? -1
          : 1;
      event.preventDefault();
      event.stopPropagation();
      items[
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? items.length - 1
            : (i + delta + items.length) % items.length
      ]?.focus();
    };
    if (keyboard) panel.dataset.keyboard = "true";
    setup();
    // Measure the natural content, keeping the sheet attached to the bottom
    // while the visible scroll area interpolates between screens.
    const section = panel.querySelector("section")!;
    const content = section.querySelector("div")!;
    const measure = () => {
      section.style.height = content.offsetHeight + "px";
    };
    measure();
    const sizing = new ResizeObserver(measure);
    sizing.observe(content);
    const observer = new ResizeObserver(position);
    observer.observe(nav || trigger);
    media.addEventListener("change", setup);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", keys, true);
    return () => {
      gestures?.dispose();
      clearTimeout(closeTimer);
      panel.removeEventListener("touchstart", start);
      panel.removeEventListener("touchend", end);
      sizing.disconnect();
      observer.disconnect();
      media.removeEventListener("change", setup);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("keydown", keys, true);
      const restore = panel.contains(document.activeElement);
      panel.close();
      if (restore) trigger.focus({ preventScroll: true });
    };
  }, [trigger, keyboard, onClose]);
  return createPortal(
    <dialog
      ref={ref}
      aria-label={label}
      className={styles.panel}
      data-page={page}
      onCancel={(event) => {
        event.preventDefault();
        (onBack ?? dismiss.current)();
      }}
      onClick={(event) => {
        if (
          event.target === event.currentTarget &&
          event.clientY < event.currentTarget.getBoundingClientRect().top
        )
          dismiss.current();
      }}
    >
      <div className={styles.grip}>
        <button
          className={styles.close}
          aria-label={t("account.close_menu", "Close menu")}
          onClick={() => dismiss.current()}
        >
          {t("workspace.close", "Close")}
        </button>
      </div>
      <section role="menu" aria-label={label}>
        <div>{children}</div>
      </section>
    </dialog>,
    document.body,
  );
}
