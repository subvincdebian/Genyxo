"use client";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { useLanguage } from "@/shared/i18n";
import { WorkspaceIcon } from "@/shared/ui/workspace";
import { useFocusTrap } from "@/shared/lib/use-focus-trap";
import styles from "./staff.module.css";

export function Modal({
  title,
  onClose,
  wide = false,
  children,
}: {
  title: string;
  onClose: () => void;
  wide?: boolean;
  children: ReactNode;
}) {
  const { t } = useLanguage();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  }, [onClose]);
  useEffect(() => {
    const element = dialog.current;
    const before = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (before instanceof HTMLElement && before.isConnected)
        before.focus({ preventScroll: true });
    };
  }, []);
  useFocusTrap(dialog, true, () => close.current());
  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      className={wide ? `${styles.modal} ${styles.wide}` : styles.modal}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles.modalInner}>
        <header className={styles.modalHead}>
          <h2 id={id}>{title}</h2>
          <button
            type="button"
            className={styles.icon}
            aria-label={t("workspace.close", "Close dialog")}
            onClick={onClose}
          >
            <WorkspaceIcon name="close" size={18} />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
