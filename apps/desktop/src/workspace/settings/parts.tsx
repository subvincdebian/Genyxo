import { useId, type CSSProperties, type ReactNode } from "react";
import { sizeText } from "@/shared/lib/record-view";
import { usePreferences } from "../preferences-context";
import { Button, Loading, Problem } from "../ui";
import { usePlace } from "./place";
import type { Remote } from "../use-remote";

export function Section({
  title,
  note,
  action,
  children,
}: {
  title?: string;
  note?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="gx-set">
      {(title || action) && (
        <header>
          <h3>{title}</h3>
          {action}
        </header>
      )}
      <div className="gx-set-card">{children}</div>
      {note && <p className="gx-set-note">{note}</p>}
    </section>
  );
}

export function Setting({
  id,
  label,
  note,
  tall = false,
  children,
}: {
  id?: string;
  label: string;
  note?: ReactNode;
  tall?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="gx-setting" data-setting={id} data-tall={tall || undefined}>
      <div>
        <span>{label}</span>
        {note && <small>{note}</small>}
      </div>
      {children}
    </div>
  );
}

export function SubLink({
  id,
  to,
  label,
  note,
  value,
  action,
}: {
  id?: string;
  to: string;
  label: string;
  note?: ReactNode;
  value?: ReactNode;
  action?: string;
}) {
  const { t } = usePreferences();
  const { open } = usePlace();
  return (
    <Setting id={id} label={label} note={note}>
      <span className="gx-value">
        {value}
        <Button
          aria-label={`${label}: ${action ?? t("Manage", "Управлять")}`}
          onClick={() => open(to)}
        >
          {action ?? t("Manage", "Управлять")}
        </Button>
      </span>
    </Setting>
  );
}

export function ResetAll({ onReset }: { onReset: () => void }) {
  const { t } = usePreferences();
  return (
    <Button tone="plain" icon="undo" className="gx-set-reset" onClick={onReset}>
      {t("Reset this section", "Вернуть этот раздел как было")}
    </Button>
  );
}

type Option<T extends string> = Readonly<{ id: T; label: string }>;
export function Select<T extends string>({
  label,
  value,
  options,
  groups,
  disabled,
  onChange,
}: {
  label: string;
  value: T;
  options?: readonly Option<T>[];
  groups?: readonly Readonly<{
    label: string;
    options: readonly Option<T>[];
  }>[];
  disabled?: boolean;
  onChange: (value: T) => void;
}) {
  const row = (option: Option<T>) => (
    <option key={option.id} value={option.id}>
      {option.label}
    </option>
  );
  return (
    <select
      className="gx-select"
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value as T)}
    >
      {options?.map(row)}
      {groups?.map((group) => (
        <optgroup key={group.label} label={group.label}>
          {group.options.map(row)}
        </optgroup>
      ))}
    </select>
  );
}

export function Slider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  unit = "",
  onChange,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const share = `${((value - min) / (max - min)) * 100}%`;
  return (
    <span className="gx-slider">
      <input
        id={id}
        type="range"
        aria-label={label}
        aria-valuetext={`${value}${unit}`}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--share": share } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output htmlFor={id}>
        {value}
        {unit}
      </output>
    </span>
  );
}

export function Loaded<T>({
  source,
  rows = 4,
  children,
}: {
  source: Remote<T>;
  rows?: number;
  children: (data: T) => ReactNode;
}) {
  const { explain } = usePreferences();
  if (source.data !== null) return children(source.data);
  if (source.error !== null)
    return (
      <Problem
        text={explain(source.error)}
        onRetry={() => void source.reload()}
      />
    );
  return <Loading rows={rows} shape="facts" />;
}

export function useSize() {
  const { locale } = usePreferences();
  return (bytes: number) => sizeText(bytes, locale);
}

export function useDates() {
  const { locale, t } = usePreferences();
  const moment = (value: string) => {
    const time = Date.parse(value);
    return Number.isFinite(time)
      ? new Date(time).toLocaleString(locale, {
          day: "numeric",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "";
  };
  const ago = (value: string) => {
    const minutes = Math.round((Date.now() - Date.parse(value)) / 60_000);
    if (!Number.isFinite(minutes)) return "";
    if (minutes < 5) return t("Active now", "Сейчас в сети");
    const words = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    if (minutes < 60) return words.format(-minutes, "minute");
    if (minutes < 1_440) return words.format(-Math.round(minutes / 60), "hour");
    return words.format(-Math.round(minutes / 1_440), "day");
  };
  return { moment, ago };
}
