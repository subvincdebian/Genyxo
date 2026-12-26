import {
  useDeferredValue,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  EMPTY_VIEW,
  pickRecords,
  readRecordView,
  recordsToCsv,
  shapeRecords,
  type RecordFilter,
  type RecordValue,
  type RecordView,
} from "@/shared/lib/record-view";
import { usePreferences } from "../preferences-context";
import { saveFile } from "../save-file";
import {
  Button,
  Icon,
  IconButton,
  MenuItems,
  NoMatches,
  Popover,
  SearchField,
  type IconName,
  type MenuEntry,
  type PopoverHandle,
} from "../ui";
import { commandKey } from "../platform";

export type Column<T> = Readonly<{
  id: string;
  label: string;
  value: (item: T) => RecordValue;
  show?: (item: T) => ReactNode;
  width?: string;
  end?: boolean;
  fixed?: boolean;
}>;
export type Filter<T> = Readonly<{
  id: string;
  label: string;
  options: readonly Readonly<{
    id: string;
    label: string;
    match: (item: T) => boolean;
  }>[];
}>;
export type BulkAction<T> = Readonly<{
  label: string;
  icon: IconName;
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
  text?: (item: T) => string;
  columns: readonly Column<T>[];
  filters?: readonly Filter<T>[];
  initial?: Partial<RecordView>;
  menu?: (item: T) => readonly MenuEntry[];
  onOpen?: (item: T) => void;
  bulk?: readonly BulkAction<T>[];
  exportName?: string;
  tools?: ReactNode;
  empty: ReactNode;
  more?: ReactNode;
  busy?: boolean;
}>;

const PAGE = 60;
const keyFor = (id: string) => `genyxo.desktop.list.${id}.v1`;

function useView(id: string, initial: Partial<RecordView>) {
  const [first] = useState<RecordView>(() => ({ ...EMPTY_VIEW, ...initial }));
  const [view, setView] = useState(() =>
    readRecordView(localStorage.getItem(keyFor(id)), first),
  );
  const change = (patch: Partial<RecordView>) => {
    const next = { ...view, ...patch };
    setView(next);
    try {
      localStorage.setItem(keyFor(id), JSON.stringify(next));
    } catch {
      return;
    }
  };
  return { view, change, first };
}

function Row<T>({
  item,
  name,
  columns,
  picked,
  selectable,
  items,
  onPick,
  onOpen,
}: {
  item: T;
  name: string;
  columns: readonly Column<T>[];
  picked: boolean;
  selectable: boolean;
  items: readonly MenuEntry[];
  onPick: (range: boolean) => void;
  onOpen?: () => void;
}) {
  const { t } = usePreferences();
  const menu = useRef<PopoverHandle>(null);
  const range = useRef(false);
  return (
    <div
      role="row"
      className="gx-record"
      tabIndex={-1}
      data-row
      data-picked={picked || undefined}
      aria-selected={selectable ? picked : undefined}
      onContextMenu={(event) => {
        if (!items.length) return;
        event.preventDefault();
        const box = event.currentTarget.getBoundingClientRect();
        menu.current?.openAt(
          event.clientX || box.left + 24,
          event.clientY || box.bottom,
        );
      }}
      onDoubleClick={onOpen}
      onClick={(event) => {
        if (!selectable || !(commandKey(event) || event.shiftKey)) return;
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
        <span role="cell" className="gx-record-pick">
          <input
            type="checkbox"
            aria-label={t(`Select ${name}`, `Выбрать: ${name}`)}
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
          data-label={column.label}
        >
          {column.show ? column.show(item) : column.value(item)}
        </span>
      ))}
      {items.length > 0 && (
        <span role="cell" className="gx-record-menu">
          <Popover
            handle={menu}
            className="gx-icon-button"
            label={t(`Actions: ${name}`, `Действия: ${name}`)}
            trigger={<Icon name="more" />}
          >
            {(close) => <MenuItems items={items} close={close} />}
          </Popover>
        </span>
      )}
    </div>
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
  columns: readonly Column<T>[];
  filters: readonly Filter<T>[];
  view: RecordView;
  counts: Readonly<Record<string, Readonly<Record<string, number>>>>;
  changed: boolean;
  onChange: (patch: Partial<RecordView>) => void;
  onReset: () => void;
}) {
  const { t } = usePreferences();
  const label = t("Filter and sort", "Фильтр и сортировка");
  const group = (
    title: string,
    items: readonly MenuEntry[],
    close: () => void,
  ) => (
    <div key={title} role="group" aria-label={title}>
      <p className="gx-filter-label" aria-hidden="true">
        {title}
      </p>
      <MenuItems items={items} close={close} />
    </div>
  );
  const movable = columns.filter((column) => !column.fixed);
  return (
    <Popover
      className={`gx-icon-button gx-filter${changed ? " is-on" : ""}`}
      popupClassName="is-view"
      label={label}
      trigger={<Icon name="filter" />}
    >
      {(close) => (
        <>
          {filters.map((filter) =>
            group(
              filter.label,
              [
                {
                  label: t("All", "Все"),
                  hint: String(counts[filter.id]?.[""] ?? 0),
                  checked: !filter.options.some(
                    ({ id }) => id === view.filters[filter.id],
                  ),
                  onSelect: () =>
                    onChange({ filters: { ...view.filters, [filter.id]: "" } }),
                },
                ...filter.options.map((option) => ({
                  label: option.label,
                  hint: String(counts[filter.id]?.[option.id] ?? 0),
                  checked: view.filters[filter.id] === option.id,
                  onSelect: () =>
                    onChange({
                      filters: { ...view.filters, [filter.id]: option.id },
                    }),
                })),
              ],
              close,
            ),
          )}
          {group(
            t("Sort", "Сортировка"),
            columns.map((column) => ({
              label: column.label,
              checked: view.sort === column.id,
              onSelect: () => onChange({ sort: column.id }),
            })),
            close,
          )}
          {group(
            t("Order", "Порядок"),
            [
              {
                label: t("Ascending", "По возрастанию"),
                checked: !view.down,
                onSelect: () => onChange({ down: false }),
              },
              {
                label: t("Descending", "По убыванию"),
                checked: view.down,
                onSelect: () => onChange({ down: true }),
              },
            ],
            close,
          )}
          {filters.length > 0 &&
            group(
              t("Group by", "Группировка"),
              [
                {
                  label: t("No groups", "Без групп"),
                  checked: !filters.some(({ id }) => id === view.group),
                  onSelect: () => onChange({ group: "" }),
                },
                ...filters.map((filter) => ({
                  label: filter.label,
                  checked: view.group === filter.id,
                  onSelect: () => onChange({ group: filter.id }),
                })),
              ],
              close,
            )}
          {movable.length > 1 &&
            group(
              t("Columns", "Столбцы"),
              movable.map((column) => ({
                label: column.label,
                checked: !view.hidden.includes(column.id),
                deeper: false,
                onSelect: () =>
                  onChange({
                    hidden: view.hidden.includes(column.id)
                      ? view.hidden.filter((id) => id !== column.id)
                      : [...view.hidden, column.id],
                  }),
              })),
              () => {},
            )}
          {changed && (
            <MenuItems
              close={close}
              items={[
                "-",
                {
                  label: t("Reset the view", "Сбросить вид"),
                  icon: "undo",
                  onSelect: onReset,
                },
              ]}
            />
          )}
        </>
      )}
    </Popover>
  );
}

const none: readonly never[] = [];

export function Records<T>({
  id,
  label,
  items,
  keyOf,
  nameOf,
  text = nameOf,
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
  busy = false,
}: Props<T>) {
  const { t } = usePreferences();
  const title = useId();
  const { view, change, first } = useView(id, initial);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const asked = useDeferredValue(query);
  const shaped = useMemo(
    () =>
      shapeRecords({
        items,
        query: asked,
        text,
        columns,
        filters: filters as readonly RecordFilter<T>[],
        view,
      }),
    [asked, columns, filters, items, text, view],
  );
  const visibleCount = Math.min(limit, shaped.items.length);
  const order = useMemo(() => shaped.items.map(keyOf), [keyOf, shaped.items]);
  const picked = useMemo(
    () => shaped.items.filter((item) => marked.has(keyOf(item))),
    [keyOf, marked, shaped.items],
  );
  const shownColumns = columns.filter(
    (column) => column.fixed || !view.hidden.includes(column.id),
  );
  const changed = JSON.stringify(view) !== JSON.stringify(first);
  const selectable = bulk.length > 0;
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
  const all = picked.length > 0 && picked.length === shaped.items.length;
  const save = () => {
    const rows = picked.length ? picked : shaped.items;
    saveFile(
      new Blob(
        [
          recordsToCsv([
            shownColumns.map((column) => column.label),
            ...rows.map((item) =>
              shownColumns.map((column) => column.value(item)),
            ),
          ]),
        ],
        { type: "text/csv;charset=utf-8" },
      ),
      `${exportName}.csv`,
    );
  };
  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.target as Element).matches("input:not([type=checkbox])")) return;
    if (commandKey(event) && event.code === "KeyA" && selectable) {
      event.preventDefault();
      setMarked(new Set(order));
      return;
    }
    if (event.key === "Escape" && picked.length) {
      event.preventDefault();
      event.stopPropagation();
      setMarked(new Set());
      return;
    }
    if (event.key === "Delete" && picked.length) {
      const action = bulk.find((item) => item.danger);
      const allowed = picked.filter((item) => action?.allow?.(item) ?? true);
      if (action && allowed.length) action.run(allowed);
      return;
    }
    if (!/^(Arrow(Up|Down)|Home|End)$/.test(event.key)) return;
    const rows = [
      ...(table.current?.querySelectorAll<HTMLElement>("[data-row]") ?? []),
    ];
    const at = rows.findIndex((row) => row.contains(document.activeElement));
    if (at < 0 || (event.target as Element).closest("[popover]")) return;
    event.preventDefault();
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? rows.length - 1
          : at + (event.key === "ArrowDown" ? 1 : -1);
    rows[Math.max(0, Math.min(rows.length - 1, next))]?.focus();
  }
  const sortBy = (column: Column<T>) => (event: MouseEvent) => {
    event.preventDefault();
    change({
      sort: column.id,
      down: view.sort === column.id ? !view.down : false,
    });
  };
  const layout = [
    ...(selectable ? ["1.75rem"] : []),
    ...shownColumns.map(
      (column, index) =>
        column.width ?? (index ? "minmax(5rem, auto)" : "minmax(9rem, 1fr)"),
    ),
    ...(menu ? ["2.25rem"] : []),
  ].join(" ");
  if (!items.length) return <div className="gx-rec-empty">{empty}</div>;
  let left = limit;
  return (
    <div className="gx-rec" onKeyDown={keys} aria-busy={busy || undefined}>
      <div className="gx-rec-tools" data-picked={picked.length || undefined}>
        {picked.length ? (
          <>
            <IconButton
              icon="close"
              label={t("Clear the selection", "Снять выделение")}
              onClick={() => setMarked(new Set())}
            />
            <strong aria-live="polite">
              {t(`Selected: ${picked.length}`, `Выбрано: ${picked.length}`)}
            </strong>
            {!all && (
              <Button tone="plain" onClick={() => setMarked(new Set(order))}>
                {t("Select all", "Выбрать все")}
              </Button>
            )}
            <span className="gx-rec-gap" />
            {bulk.map((action) => {
              const allowed = picked.filter(
                (item) => action.allow?.(item) ?? true,
              );
              return (
                <Button
                  key={action.label}
                  icon={action.icon}
                  tone={action.danger ? "danger" : "quiet"}
                  disabled={!allowed.length}
                  onClick={() => action.run(allowed)}
                >
                  {action.label}
                </Button>
              );
            })}
          </>
        ) : (
          <>
            <SearchField
              value={query}
              label={t("Search the list", "Поиск по списку")}
              onChange={(value) => {
                setQuery(value);
                setLimit(PAGE);
              }}
            />
            {tools}
            {exportName && (
              <IconButton
                icon="download"
                className="gx-filter"
                label={t("Save as CSV", "Сохранить в CSV")}
                onClick={save}
              />
            )}
          </>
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
      </div>
      {chosen.length > 0 && (
        <p className="gx-rec-chips">
          {chosen.map(({ filter, option }) => (
            <button
              key={filter.id}
              type="button"
              aria-label={t(
                `Remove the filter ${option.label}`,
                `Убрать фильтр: ${option.label}`,
              )}
              onClick={() =>
                change({ filters: { ...view.filters, [filter.id]: "" } })
              }
            >
              {filter.label}: {option.label}
              <Icon name="close" />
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
          className="gx-rec-grid"
          style={{ gridTemplateColumns: layout }}
        >
          <div role="row" className="gx-record is-head">
            {selectable && (
              <span role="columnheader" className="gx-record-pick">
                <input
                  type="checkbox"
                  aria-label={t("Select all", "Выбрать все")}
                  checked={all}
                  ref={(box) => {
                    if (box) box.indeterminate = picked.length > 0 && !all;
                  }}
                  onChange={() => setMarked(all ? new Set() : new Set(order))}
                />
              </span>
            )}
            {shownColumns.map((column) => (
              <span
                key={column.id}
                role="columnheader"
                data-end={column.end || undefined}
                aria-sort={
                  view.sort === column.id
                    ? view.down
                      ? "descending"
                      : "ascending"
                    : "none"
                }
              >
                <button type="button" onClick={sortBy(column)}>
                  {column.label}
                  <Icon name="down" />
                </button>
              </span>
            ))}
            {menu && <span role="columnheader" aria-hidden="true" />}
          </div>
          {shaped.groups.map((group) => {
            const visible = group.items.slice(0, Math.max(0, left));
            left -= visible.length;
            if (!visible.length) return null;
            const grouping = filters.find((item) => item.id === view.group);
            const name = grouping?.options.find(
              (item) => item.id === group.id,
            )?.label;
            return (
              <div
                key={group.id || "rest"}
                role="rowgroup"
                className="gx-record-group"
                aria-labelledby={grouping ? `${title}-${group.id}` : undefined}
              >
                {grouping && (
                  <p id={`${title}-${group.id}`} className="gx-record-title">
                    {name ?? t("Other", "Прочее")}
                    <small>{group.items.length}</small>
                  </p>
                )}
                {visible.map((item) => {
                  const key = keyOf(item);
                  return (
                    <Row
                      key={key}
                      item={item}
                      name={nameOf(item)}
                      columns={shownColumns}
                      picked={marked.has(key)}
                      selectable={selectable}
                      items={menu?.(item) ?? none}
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
        <NoMatches onReset={reset} />
      )}
      <footer className="gx-rec-foot">
        <span aria-live="polite">
          {visibleCount < items.length &&
            t(
              `${visibleCount} of ${items.length}`,
              `${visibleCount} из ${items.length}`,
            )}
        </span>
        {shaped.items.length > limit && (
          <Button tone="plain" onClick={() => setLimit(limit + PAGE * 2)}>
            {t("Show more", "Показать ещё")}
          </Button>
        )}
        {shaped.items.length <= limit && more}
      </footer>
    </div>
  );
}
