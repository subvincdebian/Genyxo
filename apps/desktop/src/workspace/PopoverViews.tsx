import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./ui";

export function PopoverView({
  title,
  hint,
  back,
  onBack,
  children,
}: {
  title?: string;
  hint?: string;
  back?: string;
  onBack?: () => void;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    root.current
      ?.querySelector<HTMLElement>(
        "[data-autofocus], [data-item]:not(:disabled)",
      )
      ?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={root} className="gx-view" data-deep={onBack !== undefined}>
      {onBack && (
        <button
          type="button"
          data-item
          role="menuitem"
          className="gx-item gx-view-back"
          aria-label={title ? `${title}. ${back}` : back}
          onClick={onBack}
          onKeyDown={(event) => event.key === "ArrowLeft" && onBack()}
        >
          <span className="is-flipped">
            <Icon name="right" />
          </span>
          <span className="gx-item-label">
            {title}
            {hint && <small title={hint}>{hint}</small>}
          </span>
        </button>
      )}
      {children}
    </div>
  );
}
