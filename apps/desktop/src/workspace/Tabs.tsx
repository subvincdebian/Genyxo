import { useId, type KeyboardEvent } from "react";
import { usePreferences } from "./preferences-context";
import { Icon, IconButton, Spinner, type IconName } from "./ui";

export type TabItem = Readonly<{
  id: string;
  label: string;
  title?: string;
  icon?: IconName;
  image?: string | null;
  busy?: boolean;
}>;

export function Tabs({
  label,
  items,
  active,
  onSelect,
  onClose,
}: {
  label: string;
  items: readonly TabItem[];
  active: string | null;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
}) {
  const { t } = usePreferences();
  const id = useId();
  function move(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Delete"].includes(event.key)) return;
    const buttons = [
      ...event.currentTarget.querySelectorAll<HTMLElement>("[role=tab]"),
    ];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    if (event.key === "Delete") return onClose(items[at].id);
    const next =
      (at + (event.key === "ArrowRight" ? 1 : -1) + items.length) %
      items.length;
    buttons[next].focus();
    onSelect(items[next].id);
  }
  return (
    <div className="gx-tabs" onKeyDown={move}>
      <div
        className="gx-hidden"
        role="tablist"
        aria-label={label}
        aria-owns={items.map((_, index) => `${id}-${index}`).join(" ")}
      />
      {items.map((item, index) => (
        <div
          key={item.id}
          className="gx-tab"
          role="presentation"
          data-active={item.id === active || undefined}
          ref={
            item.id === active
              ? (element) =>
                  element?.scrollIntoView({
                    block: "nearest",
                    inline: "nearest",
                  })
              : undefined
          }
          onAuxClick={(event) => {
            if (event.button === 1) onClose(item.id);
          }}
        >
          <button
            id={`${id}-${index}`}
            type="button"
            role="tab"
            aria-keyshortcuts="Delete"
            aria-selected={item.id === active}
            tabIndex={item.id === active ? 0 : -1}
            title={item.title}
            onClick={() => onSelect(item.id)}
          >
            {item.busy ? (
              <Spinner />
            ) : item.image ? (
              <img src={item.image} alt="" draggable={false} />
            ) : (
              item.icon && <Icon name={item.icon} />
            )}
            <span>{item.label}</span>
          </button>
          <IconButton
            icon="close"
            label={t(`Close ${item.label}`, `Закрыть: ${item.label}`)}
            tabIndex={-1}
            onClick={() => onClose(item.id)}
          />
        </div>
      ))}
    </div>
  );
}
