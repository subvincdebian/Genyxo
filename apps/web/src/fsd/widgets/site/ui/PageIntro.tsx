import type { ReactNode } from "react";
import styles from "./content.module.css";

export function PageIntro({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <header className={styles.intro}>
      <h1>{title}</h1>
      <p>{text}</p>
      {children}
    </header>
  );
}
