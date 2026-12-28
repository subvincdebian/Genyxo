import styles from "./document.module.css";

export interface DocumentSection {
  readonly id: string;
  readonly label: string;
}

export function DocumentContents({
  title,
  sections,
}: {
  title: string;
  sections: readonly DocumentSection[];
}) {
  const list = (
    <ul>
      {sections.map((section) => (
        <li key={section.id}>
          <a href={`#${section.id}`}>{section.label}</a>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <nav className={styles.contents} aria-label={title}>
        <p>{title}</p>
        {list}
      </nav>
      <details className={styles.contentsPhone}>
        <summary>{title}</summary>
        {list}
      </details>
    </>
  );
}
