"use client";

import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { useLanguage } from "@/shared/i18n";
import styles from "./checkout.module.css";

const compact = "(max-width: 920px)";

function subscribe(update: () => void) {
  const media = window.matchMedia(compact);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

export function openReview(dialog: HTMLDialogElement | null) {
  if (!dialog || dialog.open) return;
  window.history.pushState({ gxReview: true }, "", window.location.href);
  dialog.showModal();
  dialog.scrollTop = 0;
}

export function OrderReview({
  children,
  dialogRef,
  footer,
}: {
  footer: ReactNode;
  children: ReactNode;
  dialogRef: RefObject<HTMLDialogElement | null>;
}) {
  const { t } = useLanguage();
  const mobile = useSyncExternalStore(
    subscribe,
    () => matchMedia(compact).matches,
    () => false,
  );
  const drag = useRef<{ id: number; start: number; time: number } | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    // Give the sheet its own history entry so Back returns to the selected pack.
    if (!dialog) {
      if (window.history.state?.gxReview && !matchMedia(compact).matches)
        window.history.back();
      return;
    }
    const sync = () => {
      if (window.history.state?.gxReview) {
        if (!dialog.open) dialog.showModal();
      } else {
        dialog.close();
      }
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [mobile, dialogRef]);

  const title = (
    <h2 id="order-title">{t("checkout.summary", "Order summary")}</h2>
  );
  if (!mobile)
    return (
      <aside className={styles.summary} aria-labelledby="order-title">
        <div className={styles.summaryCard}>
          {title}
          {children}
        </div>
        {footer}
      </aside>
    );

  const dismiss = () => {
    if (!dialogRef.current?.open) return;
    if (window.history.state?.gxReview) window.history.back();
    else dialogRef.current.close();
  };

  function endDrag(event: React.PointerEvent<HTMLElement>) {
    const gesture = drag.current;
    const dialog = dialogRef.current;
    if (!dialog || !gesture || gesture.id !== event.pointerId) return;
    drag.current = null;
    const distance = event.clientY - gesture.start;
    const velocity = distance / Math.max(1, event.timeStamp - gesture.time);
    delete dialog.dataset.dragging;
    if (
      event.type === "pointerup" &&
      (distance > dialog.offsetHeight * 0.22 ||
        (distance > 40 && velocity > 0.65))
    ) {
      dismiss();
    } else {
      dialog.style.removeProperty("--pull");
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className={styles.sheet}
      aria-labelledby="order-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
      }}
      onClose={() => {
        const dialog = dialogRef.current;
        if (dialog) {
          delete dialog.dataset.dragging;
          dialog.style.removeProperty("--pull");
        }
        drag.current = null;
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const box = event.currentTarget.getBoundingClientRect();
        if (
          event.clientY < box.top ||
          event.clientX < box.left ||
          event.clientX > box.right
        )
          dismiss();
      }}
    >
      <div
        className={styles.sheetHeader}
        onPointerDown={(event) => {
          if (
            !event.isPrimary ||
            event.button !== 0 ||
            (event.target as Element).closest("button")
          )
            return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = {
            id: event.pointerId,
            start: event.clientY,
            time: event.timeStamp,
          };
        }}
        onPointerMove={(event) => {
          const dialog = dialogRef.current;
          if (!dialog?.open || drag.current?.id !== event.pointerId) return;
          dialog.dataset.dragging = "true";
          dialog.style.setProperty(
            "--pull",
            Math.max(0, event.clientY - drag.current.start) + "px",
          );
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
      >
        {title}
        <button
          type="button"
          className={styles.dismiss}
          aria-label={t("checkout.dismiss", "Close order summary")}
          onClick={dismiss}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </div>
      {children}
      {footer}
    </dialog>
  );
}
