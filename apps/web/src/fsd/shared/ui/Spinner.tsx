"use client";

import styles from "./Spinner.module.css";

export type SpinnerSize = "xs" | "sm" | "md" | "lg" | "xl";

export function Spinner({
  size = "md",
  className = "",
  label,
}: {
  size?: SpinnerSize;
  className?: string;
  label?: string;
}) {
  return (
    <span
      className={`${styles.spinner} ${styles[size]}${className ? ` ${className}` : ""}`}
      role={label ? "status" : undefined}
      aria-live={label ? "polite" : undefined}
      aria-hidden={label ? undefined : true}
    >
      <svg className={styles.svg} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle className={styles.track} cx="12" cy="12" r="9.5" strokeWidth="2.5" />
        <circle className={styles.arc} cx="12" cy="12" r="9.5" strokeWidth="2.5" />
      </svg>
      {label ? <span className={styles.srOnly}>{label}</span> : null}
    </span>
  );
}

export function TopProgressBar({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div className={styles.bar} aria-hidden="true">
      <div className={styles.barFill} />
    </div>
  );
}
