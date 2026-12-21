"use client";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { bindGestures } from "@/shared/lib/sheet-gestures";
import { leaveGhost } from "@/shared/lib/motion";
import styles from "./account-dropdown.module.css";

type Props = {
  trigger: HTMLElement;
  keyboard: boolean;
  label: string;
  onClose: () => void;
  onBack?: () => void;
  children: ReactNode;
};

export function AccountPanel({
  trigger,
  keyboard,
  label,
  onClose,
  onBack,
  children,
}: Props) {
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
    let gestures: ReturnType<typeof bindGestures> | undefined;
    const setup = () => {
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
          leaveGhost(
            panel,
            [{ opacity: 1 }, { opacity: 0, transform: "scale(.98)" }],
            140,
          );
          onClose();
        };
      }
      panel
        .querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus({ preventScroll: true });
    };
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
          '[role^="menuitem"]:not(:disabled)',
        ),
      );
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
    const observer = new ResizeObserver(position);
    observer.observe(nav || trigger);
    media.addEventListener("change", setup);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", keys, true);
    return () => {
      gestures?.dispose();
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
      <div className={styles.grip} aria-hidden="true" />
      <section role="menu" aria-label={label}>
        {children}
      </section>
    </dialog>,
    document.body,
  );
}
