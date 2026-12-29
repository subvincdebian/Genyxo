"use client";
import type { ButtonHTMLAttributes } from "react";
import { Spinner } from "@/shared/ui/Spinner";
import styles from "./staff.module.css";

export function Button({
  tone = "plain",
  busy = false,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  tone?: "main" | "plain" | "quiet" | "danger";
  busy?: boolean;
}) {
  return (
    <button
      {...rest}
      type={type}
      className={styles.button}
      data-tone={tone}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
    >
      {busy && <Spinner size="sm" />}
      {children}
    </button>
  );
}
