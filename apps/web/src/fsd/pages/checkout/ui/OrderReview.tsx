"use client";

import {
  useEffect,
  useRef,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";
import { useLanguage } from "@/shared/i18n";
import { bindGestures } from "@/shared/lib/sheet-gestures";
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
  dialog.querySelector("section")?.scrollTo(0, 0);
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

  const release = useRef<(() => void) | null>(null);
  const dismiss = () => release.current?.();

  useEffect(() => {
    const sheet = dialogRef.current;
    if (!sheet) return;
    const controls = bindGestures(sheet, styles.sheetHeader, dismissReview);
    release.current = controls.dismiss;
    return () => {
      release.current = null;
      controls.dispose();
    };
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

  return (
    <dialog
      ref={dialogRef}
      className={styles.sheet}
      aria-labelledby="order-title"
      onCancel={(event) => {
        event.preventDefault();
        dismiss();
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
      <div className={styles.sheetHeader}>
        {title}
        <button
          type="button"
          className={styles.dismiss}
          aria-label={t("checkout.dismiss", "Close order summary")}
          onClick={dismiss}
        >
          <svg
            width="16"
            height="16"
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

function dismissReview(sheet: HTMLDialogElement) {
  if (!sheet.open || sheet.dataset.closing) return;
  sheet.dataset.closing = "true";
  if (window.history.state?.gxReview) window.history.back();
  else sheet.close();
}
