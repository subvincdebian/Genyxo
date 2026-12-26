"use client";
import {
  useDeferredValue,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import {
  EMPTY_VIEW,
  pickRecords,
  readRecordView,
  recordsToCsv,
  shapeRecords,
  type RecordValue,
  type RecordView,
} from "@/shared/lib/record-view";
import {
  WorkspaceIcon,
  WorkspaceMenu,
  WorkspaceTooltip,
} from "@/shared/ui/workspace";
import { fill, saveFile } from "../model/files";
import { Action, useAccountText } from "./account-ui";
import styles from "./RecordList.module.css";

export type RecordColumn<T> = Readonly<{
  id: string;
  label: string;
  value: (item: T) => RecordValue;
  show?: (item: T) => ReactNode;
  width?: string;
  end?: boolean;
  fixed?: boolean;
}>;
export type RecordFilter<T> = Readonly<{
  id: string;
  label: string;
  options: readonly Readonly<{
    id: string;
    label: string;
    match: (item: T) => boolean;
  }>[];
}>;
export type RecordAction = Readonly<{
  label: string;
  icon: string;
  danger?: boolean;
  run: () => void;
}>;
export type RecordBulk<T> = Readonly<{
  label: string;
  icon: string;
  danger?: boolean;
  allow?: (item: T) => boolean;
  run: (items: readonly T[]) => void;
}>;
type Props<T> = Readonly<{
  id: string;
  label: string;
  items: readonly T[];
  keyOf: (item: T) => string;
  nameOf: (item: T) => string;
  textOf?: (item: T) => string;
  columns: readonly RecordColumn<T>[];
  filters?: readonly RecordFilter<T>[];
  initial?: Partial<RecordView>;
  menu?: (item: T) => readonly RecordAction[];
  onOpen?: (item: T) => void;
  bulk?: readonly RecordBulk<T>[];
  exportName?: string;
  tools?: ReactNode;
  empty: ReactNode;
  more?: ReactNode;
}>;
type Place = Readonly<{
  trigger?: HTMLElement | null;
  point?: { x: number; y: number };
}>;

const PAGE = 50;
const none: readonly never[] = [];
const keyFor = (id: string) => `genyxo.settings.list.${id}.v1`;
const read = (id: string) => {
  try {
    return localStorage.getItem(keyFor(id));
  } catch {
    return null;
  }
};

function MenuRow({
  label,
  icon,
  hint,
  checked,
  danger,
  onClick,
}: {
  label: string;
  icon?: string;
  hint?: string;
  checked?: boolean;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role={checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={checked}
      className={danger ? styles.dangerItem : undefined}
      onClick={onClick}
    >
      {icon && <WorkspaceIcon name={icon} size={16} />}
      <span>{label}</span>
      {hint && <small>{hint}</small>}
      {checked !== undefined && (
        <i aria-hidden="true">
          {checked && <WorkspaceIcon name="check" size={14} />}
        </i>
      )}
    </button>
  );
}

function ViewMenu<T>({
  columns,
  filters,
  view,
  counts,
  changed,
  onChange,
  onReset,
}: {
  columns: readonly RecordColumn<T>[];
  filters: readonly RecordFilter<T>[];
  view: RecordView;
  counts: Readonly<Record<string, Readonly<Record<string, number>>>>;
  changed: boolean;
  onChange: (patch: Partial<RecordView>) => void;
  onReset: () => void;
}) {
  const { text } = useAccountText();
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const label = text("list_view", "Filter and sort");
  const movable = columns.filter((column) => !column.fixed);
  const group = (title: string, rows: ReactNode) => (
    <div role="group" aria-label={title} key={title}>
      <p aria-hidden="true">{title}</p>
      {rows}
    </div>
  );
  return (
    <>
      <WorkspaceTooltip label={label} side="bottom">
        <button
          type="button"
          className={styles.tool}
          data-on={changed || undefined}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={Boolean(trigger)}
          onClick={(event) => setTrigger(trigger ? null : event.currentTarget)}
        >
          <WorkspaceIcon name="sort" size={18} />
        </button>
      </WorkspaceTooltip>
      {trigger && (
        <WorkspaceMenu
          trigger={trigger}
          placement="auto"
          className={styles.menu}
          onClose={() => setTrigger(null)}
        >
          {filters.map((filter) => {
            const chosen = filter.options.some(
              ({ id }) => id === view.filters[filter.id],
            );
            return group(
              filter.label,
              <>
                <MenuRow
                  label={text("list_all", "All")}
                  hint={String(counts[filter.id]?.[""] ?? 0)}
                  checked={!chosen}
                  onClick={() =>
                    onChange({ filters: { ...view.filters, [filter.id]: "" } })
                  }
                />
                {filter.options.map((option) => (
                  <MenuRow
                    key={option.id}
                    label={option.label}
                    hint={String(counts[filter.id]?.[option.id] ?? 0)}
                    checked={view.filters[filter.id] === option.id}
                    onClick={() =>
                      onChange({
                        filters: { ...view.filters, [filter.id]: option.id },
                      })
                    }
                  />
                ))}
              </>,
            );
          })}
          {group(
            text("list_sort", "Sort by"),
            columns.map((column) => (
              <MenuRow
                key={column.id}
                label={column.label}
                checked={view.sort === column.id}
                onClick={() => onChange({ sort: column.id })}
              />
            )),
          )}
          {group(
            text("list_order", "Order"),
            [false, true].map((down) => (
              <MenuRow
                key={String(down)}
                label={
                  down
                    ? text("list_down", "Descending")
                    : text("list_up", "Ascending")
                }
                checked={view.down === down}
                onClick={() => onChange({ down })}
              />
            )),
          )}
          {filters.length > 0 &&
            group(
              text("list_group", "Group by"),
              <>
                <MenuRow
                  label={text("list_no_groups", "No groups")}
                  checked={!filters.some(({ id }) => id === view.group)}
                  onClick={() => onChange({ group: "" })}
                />
                {filters.map((filter) => (
                  <MenuRow
                    key={filter.id}
                    label={filter.label}
                    checked={view.group === filter.id}
                    onClick={() => onChange({ group: filter.id })}
                  />
                ))}
              </>,
            )}
          {movable.length > 1 &&
            group(
              text("list_columns", "Columns"),
              movable.map((column) => {
                const hidden = view.hidden.includes(column.id);
                return (
                  <MenuRow
                    key={column.id}
                    label={column.label}
                    checked={!hidden}
                    onClick={() =>
                      onChange({
                        hidden: hidden
                          ? view.hidden.filter((id) => id !== column.id)
                          : [...view.hidden, column.id],
                      })
                    }
                  />
                );
              }),
            )}
          {changed && (
            <div>
              <MenuRow
                label={text("list_reset", "Reset the view")}
                icon="restore"
                onClick={onReset}
              />
            </div>
          )}
        </WorkspaceMenu>
      )}
    </>
  );
}

function RecordRow<T>({
  item,
  name,
  columns,
  picked,
  selectable,
  actions,
  onPick,
  onOpen,
}: {
  item: T;
  name: string;
  columns: readonly RecordColumn<T>[];
  picked: boolean;
  selectable: boolean;
  actions: readonly RecordAction[];
  onPick: (range: boolean) => void;
  onOpen?: () => void;
}) {
  const { text } = useAccountText();
  const [place, setPlace] = useState<Place | null>(null);
  const range = useRef(false);
  const label = `${text("list_actions", "Actions")}: ${name}`;
  return (
    <div
      role="row"
      className={styles.row}
      tabIndex={-1}
      data-row=""
      data-picked={picked || undefined}
      aria-selected={selectable ? picked : undefined}
      onContextMenu={(event) => {
        if (!actions.length) return;
        event.preventDefault();
        const box = event.currentTarget.getBoundingClientRect();
        setPlace({
          trigger: event.currentTarget,
          point: {
            x: event.clientX || box.left + 24,
            y: event.clientY || box.bottom,
          },
        });
      }}
      onDoubleClick={onOpen}
      onClick={(event) => {
        if (!selectable || !(event.ctrlKey || event.metaKey || event.shiftKey))
          return;
        if ((event.target as Element).closest("button, a, input")) return;
        onPick(event.shiftKey);
      }}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === " " && selectable) {
          event.preventDefault();
          onPick(event.shiftKey);
        } else if (event.key === "Enter" && onOpen) {
          event.preventDefault();
          onOpen();
        }
      }}
    >
      {selectable && (
        <span role="cell" className={styles.pick}>
          <input
            type="checkbox"
            aria-label={`${text("list_select", "Select")}: ${name}`}
            checked={picked}
            onClick={(event) => {
              range.current = event.shiftKey;
            }}
            onChange={() => {
              onPick(range.current);
              range.current = false;
            }}
          />
        </span>
      )}
      {columns.map((column, index) => (
        <span
          key={column.id}
          role="cell"
          data-end={column.end || undefined}
          data-main={index === 0 || undefined}
          data-label={column.end && index ? column.label : undefined}
        >
          {column.show ? column.show(item) : column.value(item)}
        </span>
      ))}
      {actions.length > 0 && (
        <span role="cell" className={styles.actions}>
          <button
            type="button"
            className={styles.tool}
            aria-label={label}
            aria-haspopup="menu"
            aria-expanded={Boolean(place)}
            onClick={(event) =>
              setPlace(place ? null : { trigger: event.currentTarget })
            }
          >
            <WorkspaceIcon name="more" size={18} />
          </button>
          {place && (
            <WorkspaceMenu
              trigger={place.trigger}
              anchor={place.point}
              placement={place.point ? "bottom" : "auto"}
              className={styles.menu}
              onClose={() => setPlace(null)}
            >
              {actions.map((action) => (
                <MenuRow
                  key={action.label}
                  label={action.label}
                  icon={action.icon}
                  danger={action.danger}
                  onClick={() => {
                    setPlace(null);
                    action.run();
                  }}
                />
              ))}
            </WorkspaceMenu>
          )}
        </span>
      )}
    </div>
  );
}

export function RecordList<T>({
  id,
  label,
  items,
  keyOf,
  nameOf,
  textOf = nameOf,
  columns,
  filters = none,
  initial = {},
  menu,
  onOpen,
  bulk = none,
  exportName,
  tools,
  empty,
  more,
}: Props<T>) {
  const { text, lang } = useAccountText();
  const title = useId();
  const [first] = useState<RecordView>(() => ({ ...EMPTY_VIEW, ...initial }));
  const [view, setView] = useState(() => readRecordView(read(id), first));
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const asked = useDeferredValue(query);
  const change = (patch: Partial<RecordView>) => {
    const next = { ...view, ...patch };
    setView(next);
    try {
      localStorage.setItem(keyFor(id), JSON.stringify(next));
    } catch {
      return;
    }
  };
  const shaped = useMemo(
    () =>
      shapeRecords({
        items,
        query: asked,
        text: textOf,
        columns,
        filters,
        view,
      }),
    [asked, columns, filters, items, textOf, view],
  );
  const order = useMemo(() => shaped.items.map(keyOf), [keyOf, shaped.items]);
  const picked = shaped.items.filter((item) => marked.has(keyOf(item)));
  const shown = columns.filter(
    (column) => column.fixed || !view.hidden.includes(column.id),
  );
  const changed = JSON.stringify(view) !== JSON.stringify(first);
  const selectable = bulk.length > 0;
  const all = picked.length > 0 && picked.length === shaped.items.length;
  const chosen = filters.flatMap((filter) => {
    const option = filter.options.find(
      (item) => item.id === view.filters[filter.id],
    );
    return option ? [{ filter, option }] : [];
  });
  const reset = () => {
    setQuery("");
    change(first);
  };
  const pick = (key: string, range: boolean) => {
    setMarked((now) => pickRecords(order, now, key, anchor.current, range));
    anchor.current = key;
  };
  const save = () =>
    saveFile(
      recordsToCsv([
        shown.map((column) => column.label),
        ...shaped.items.map((item) =>
          shown.map((column) => column.value(item)),
        ),
      ]),
      `${exportName}.csv`,
      "text/csv;charset=utf-8",
    );
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target as Element;
    if (
      !event.currentTarget.contains(target) ||
      target.matches("input:not([type=checkbox])")
    )
      return;
    if (
      (event.ctrlKey || event.metaKey) &&
      event.code === "KeyA" &&
      selectable
    ) {
      event.preventDefault();
      setMarked(new Set(order));
    } else if (event.key === "Escape" && picked.length) {
      event.preventDefault();
      setMarked(new Set());
    } else if (event.key === "Delete" && picked.length) {
      const action = bulk.find((item) => item.danger);
      const allowed = picked.filter((item) => action?.allow?.(item) ?? true);
      if (action && allowed.length) action.run(allowed);
    } else if (/^(Arrow(Up|Down)|Home|End)$/.test(event.key)) {
      const rows = [
        ...(table.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []),
      ];
      const at = rows.findIndex((row) => row.contains(document.activeElement));
      if (at < 0) return;
      event.preventDefault();
      const next =
        event.key === "Home"
          ? 0
          : event.key === "End"
            ? rows.length - 1
            : at + (event.key === "ArrowDown" ? 1 : -1);
      rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus();
    }
  }
  if (!items.length) return <div className={styles.empty}>{empty}</div>;
  const layout = [
    ...(selectable ? ["1.75rem"] : []),
    ...shown.map(
      (column, index) =>
        column.width ?? (index ? "minmax(5rem, auto)" : "minmax(9rem, 1fr)"),
    ),
    ...(menu ? ["2.5rem"] : []),
  ].join(" ");
  const starts = shaped.groups.map((_, index) =>
    shaped.groups
      .slice(0, index)
      .reduce((sum, group) => sum + group.items.length, 0),
  );
  const grouping = filters.find((item) => item.id === view.group);
  return (
    <div className={styles.list} onKeyDown={keys}>
      <div className={styles.tools}>
        {picked.length ? (
          <>
            <button
              type="button"
              className={styles.tool}
              aria-label={text("list_clear", "Clear the selection")}
              onClick={() => setMarked(new Set())}
            >
              <WorkspaceIcon name="close" size={18} />
            </button>
            <strong aria-live="polite">
              {text("list_selected", "Selected")}: {picked.length}
            </strong>
            {!all && (
              <button
                type="button"
                className={styles.plain}
                onClick={() => setMarked(new Set(order))}
              >
                {text("list_select_all", "Select all")}
              </button>
            )}
            <span className={styles.gap} />
            {bulk.map((action) => {
              const allowed = picked.filter(
                (item) => action.allow?.(item) ?? true,
              );
              return (
                <Action
                  key={action.label}
                  danger={action.danger}
                  disabled={!allowed.length}
                  onClick={() => {
                    action.run(allowed);
                    setMarked(new Set());
                  }}
                >
                  <WorkspaceIcon name={action.icon} size={16} />
                  {action.label}
                </Action>
              );
            })}
          </>
        ) : (
          <>
            <label className={styles.search}>
              <WorkspaceIcon name="search" size={16} />
              <input
                type="search"
                value={query}
                aria-label={text("list_search", "Search the list")}
                placeholder={text("list_search", "Search the list")}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setLimit(PAGE);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && query) {
                    event.preventDefault();
                    setQuery("");
                  }
                }}
              />
            </label>
            {tools}
            {exportName && (
              <WorkspaceTooltip
                label={text("list_csv", "Save as CSV")}
                side="bottom"
              >
                <button
                  type="button"
                  className={styles.tool}
                  aria-label={text("list_csv", "Save as CSV")}
                  onClick={save}
                >
                  <WorkspaceIcon name="download" size={18} />
                </button>
              </WorkspaceTooltip>
            )}
            <ViewMenu
              columns={columns}
              filters={filters}
              view={view}
              counts={shaped.counts}
              changed={changed}
              onChange={change}
              onReset={reset}
            />
          </>
        )}
      </div>
      {chosen.length > 0 && (
        <p className={styles.chips}>
          {chosen.map(({ filter, option }) => (
            <button
              key={filter.id}
              type="button"
              aria-label={`${text("list_drop_filter", "Remove the filter")}: ${option.label}`}
              onClick={() =>
                change({ filters: { ...view.filters, [filter.id]: "" } })
              }
            >
              {filter.label}: {option.label}
              <WorkspaceIcon name="close" size={12} />
            </button>
          ))}
        </p>
      )}
      {shaped.items.length ? (
        <div
          ref={table}
          role="table"
          aria-label={label}
          aria-rowcount={shaped.items.length}
          className={styles.grid}
          style={{ gridTemplateColumns: layout }}
        >
          <div role="row" className={`${styles.row} ${styles.head}`}>
            {selectable && (
              <span role="columnheader" className={styles.pick}>
                <input
                  type="checkbox"
                  aria-label={text("list_select_all", "Select all")}
                  checked={all}
                  ref={(box) => {
                    if (box) box.indeterminate = picked.length > 0 && !all;
                  }}
                  onChange={() => setMarked(all ? new Set() : new Set(order))}
                />
              </span>
            )}
            {shown.map((column) => {
              const active = view.sort === column.id;
              return (
                <span
                  key={column.id}
                  role="columnheader"
                  data-end={column.end || undefined}
                  aria-sort={
                    active ? (view.down ? "descending" : "ascending") : "none"
                  }
                >
                  <button
                    type="button"
                    onClick={() =>
                      change({
                        sort: column.id,
                        down: active ? !view.down : false,
                      })
                    }
                  >
                    {column.label}
                    <WorkspaceIcon name="chevron-down" size={12} />
                  </button>
                </span>
              );
            })}
            {menu && <span role="columnheader" aria-hidden="true" />}
          </div>
          {shaped.groups.map((group, index) => {
            const visible = group.items.slice(
              0,
              Math.max(0, limit - starts[index]),
            );
            if (!visible.length) return null;
            const name = grouping?.options.find(
              (item) => item.id === group.id,
            )?.label;
            return (
              <div
                key={group.id || "rest"}
                role="rowgroup"
                className={styles.group}
                aria-labelledby={grouping ? `${title}-${group.id}` : undefined}
              >
                {grouping && (
                  <p id={`${title}-${group.id}`} className={styles.groupTitle}>
                    {name ?? text("list_other", "Other")}
                    <small>{group.items.length}</small>
                  </p>
                )}
                {visible.map((item) => {
                  const key = keyOf(item);
                  return (
                    <RecordRow
                      key={key}
                      item={item}
                      name={nameOf(item)}
                      columns={shown}
                      picked={marked.has(key)}
                      selectable={selectable}
                      actions={menu?.(item) ?? none}
                      onPick={(range) => pick(key, range)}
                      onOpen={onOpen && (() => onOpen(item))}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      ) : (
        <div className={styles.empty}>
          <p>{text("list_nothing", "Nothing found")}</p>
          <Action onClick={reset}>
            {text("list_reset_filters", "Reset search and filters")}
          </Action>
        </div>
      )}
      <footer className={styles.foot}>
        <span aria-live="polite">
          {Math.min(limit, shaped.items.length) < items.length &&
            fill(text("list_of", "{shown} of {total}"), {
              shown: Math.min(limit, shaped.items.length).toLocaleString(lang),
              total: items.length.toLocaleString(lang),
            })}
        </span>
        {shaped.items.length > limit ? (
          <button
            type="button"
            className={styles.plain}
            onClick={() => setLimit(limit + PAGE * 2)}
          >
            {text("list_more", "Show more")}
          </button>
        ) : (
          more
        )}
      </footer>
    </div>
  );
}
