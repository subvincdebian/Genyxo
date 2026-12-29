"use client";

import { useLanguage } from "@/shared/i18n";
import type { UndoState } from "@/shared/lib/use-undo";
import { GenyxoIcon } from "./genyxo-icons";
import styles from "./UndoBar.module.css";

export function UndoBar({ state }: { state: UndoState }) {
  const { t } = useLanguage();
  return (
    <div className={styles.region} role="status">
      {state.label && (
        <div className={styles.bar}>
          <span>{state.label}</span>
          <button type="button" onClick={state.undo}>
            {t("site.undo", "Undo")}
          </button>
          <button
            type="button"
            className={styles.close}
            aria-label={t("workspace.dismiss", "Dismiss")}
            onClick={state.finish}
          >
            <GenyxoIcon name="close" size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
