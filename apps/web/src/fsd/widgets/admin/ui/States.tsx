"use client";
import type { ReactNode } from "react";
import { Button, useWords } from "@/features/admin";
import { Bone, bones, SkeletonShell } from "@/shared/ui/Skeleton";
import styles from "./portal.module.css";

export function Failed({ retry }: { retry: () => void }) {
  const w = useWords();
  return (
    <div role="alert" className={styles.state}>
      <p>{w("load_failed")}</p>
      <Button onClick={retry}>{w("retry")}</Button>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className={styles.state}>{children}</p>;
}

export function Loading({ rows = 6 }: { rows?: number }) {
  const w = useWords();
  return (
    <SkeletonShell label={w("loading")}>
      <div className={styles.waiting}>
        {bones(rows, (index) => (
          <Bone key={index} height={index ? 44 : 110} radius={12} />
        ))}
      </div>
    </SkeletonShell>
  );
}

export function Loaded<Data>({
  query,
  rows,
  children,
}: {
  query: {
    data: Data | undefined;
    isError: boolean;
    isPlaceholderData: boolean;
    refetch: () => unknown;
  };
  rows?: number;
  children: (data: Data) => ReactNode;
}) {
  if (query.isError) return <Failed retry={() => void query.refetch()} />;
  if (query.data === undefined) return <Loading rows={rows} />;
  return (
    <div
      className={styles.loaded}
      data-old={query.isPlaceholderData || undefined}
      aria-busy={query.isPlaceholderData}
    >
      {children(query.data)}
    </div>
  );
}

export function Badge({
  tone = "calm",
  children,
}: {
  tone?: "calm" | "good" | "warn" | "bad";
  children: ReactNode;
}) {
  return (
    <span className={styles.badge} data-tone={tone}>
      {children}
    </span>
  );
}

export function Panel({
  title,
  note,
  actions,
  children,
}: {
  title?: ReactNode;
  note?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.panel}>
      {(title || actions) && (
        <header>
          <div>
            {title && <h2>{title}</h2>}
            {note && <p>{note}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function PageHead({
  title,
  note,
  children,
}: {
  title: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={styles.pageHead}>
      <div>
        <h1>{title}</h1>
        {note && <p>{note}</p>}
      </div>
      {children && <div className={styles.pageActions}>{children}</div>}
    </header>
  );
}
