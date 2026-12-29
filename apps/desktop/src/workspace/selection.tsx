import { useEffect, useState, type ReactNode } from "react";
import { usePreferences } from "./preferences-context";
import { Button, Icon, IconButton } from "./ui";

export function useSelection<T extends Readonly<{ id: number }>>(
  items: readonly T[],
) {
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const chosen = items.filter((item) => selected.has(item.id));
  const selecting = chosen.length > 0;
  useEffect(() => {
    if (!selecting) return;
    const leave = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        document.querySelector("dialog[open], :popover-open")
      )
        return;
      event.preventDefault();
      setSelected(new Set());
    };
    window.addEventListener("keydown", leave);
    return () => window.removeEventListener("keydown", leave);
  }, [selecting]);
  return {
    chosen,
    selecting,
    has: (id: number) => selected.has(id),
    toggle: (id: number) =>
      setSelected((now) => {
        const next = new Set(now);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    clear: () => setSelected(new Set()),
    all: () => setSelected(new Set(items.map((item) => item.id))),
    total: items.length,
  };
}
export type Selection = Omit<
  ReturnType<typeof useSelection<{ id: number }>>,
  "chosen"
> &
  Readonly<{ chosen: readonly unknown[] }>;

export function SelectBox({
  id,
  name,
  selection,
  className = "",
}: {
  id: number;
  name: string;
  selection: Selection;
  className?: string;
}) {
  const { t } = usePreferences();
  return (
    <button
      type="button"
      role="checkbox"
      className={`gx-check gx-tile-check ${className}`}
      aria-checked={selection.has(id)}
      aria-label={t(`Select ${name}`, `Выбрать ${name}`)}
      onClick={() => selection.toggle(id)}
    >
      <Icon name="check" />
    </button>
  );
}

export function SelectionBar({
  selection,
  children,
}: {
  selection: Selection;
  children: ReactNode;
}) {
  const { t } = usePreferences();
  const count = selection.chosen.length;
  if (!count) return null;
  return (
    <div
      className="gx-selection"
      role="toolbar"
      aria-label={t("Selected items", "Выбранное")}
    >
      <span>{t(`Selected: ${count}`, `Выбрано: ${count}`)}</span>
      {count < selection.total && (
        <Button tone="plain" onClick={selection.all}>
          {t("Select all", "Выбрать все")}
        </Button>
      )}
      {children}
      <IconButton
        icon="close"
        label={t("Clear selection", "Снять выделение")}
        onClick={selection.clear}
      />
    </div>
  );
}
