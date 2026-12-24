import type { ReactNode } from "react";
import styles from "./Skeleton.module.css";

export function Bone({ width = "100%", height = 12, radius, className = "" }: { width?: number | string; height?: number | string; radius?: number | string; className?: string }) {
  return <span className={`${styles.bone} ${className}`} style={{ width, height, borderRadius: radius }} />;
}

export function SkeletonShell({ label, children }: { label: string; children: ReactNode }) {
  return <div className={styles.shell} role="status" aria-label={label}><div aria-hidden="true">{children}</div></div>;
}

export const bones = (count: number, draw: (index: number) => ReactNode) => Array.from({ length: count }, (_, index) => draw(index));
