import { useState } from "react";
import {
  sheetColors,
  type CellAlign,
  type CellFormat,
  type CellStyle,
  type SheetColor,
} from "@genyxo/contracts/sheet-core";
import { usePreferences } from "./preferences-context";
import type { SheetAxis } from "./sheet-edit";
import { Icon, IconButton, Menu, Popover, type IconName } from "./ui";

export type SheetCommand =
  | Readonly<{ kind: "style"; style: CellStyle | null }>
  | Readonly<{ kind: "digits"; by: 1 | -1 }>
  | Readonly<{ kind: "freeze" | "clear" }>
  | Readonly<{
      kind: "total";
      name: "SUM" | "AVERAGE" | "COUNT" | "MIN" | "MAX";
    }>
  | Readonly<{ kind: "insert" | "delete"; axis: SheetAxis; after: boolean }>;

export function SheetToolbar({
  style,
  frozen,
  off,
  run,
}: {
  style: CellStyle | undefined;
  frozen: boolean;
  off: boolean;
  run: (command: SheetCommand) => void;
}) {
  const { t } = usePreferences();
  const aligns = [
    ["left", "alignLeft", t("Left", "Слева")],
    ["center", "alignCenter", t("Center", "По центру")],
    ["right", "alignRight", t("Right", "Справа")],
  ] as const satisfies readonly (readonly [CellAlign, IconName, string])[];
  const formats: readonly (readonly [
    CellFormat | undefined,
    string,
    string,
  ])[] = [
    [undefined, t("Automatic", "Автоматически"), "12"],
    ["number", t("Number", "Число"), "1 250"],
    ["percent", t("Percent", "Проценты"), "12%"],
    ["uah", t("Hryvnia", "Гривна"), "₴"],
    ["usd", t("Dollar", "Доллар"), "$"],
    ["eur", t("Euro", "Евро"), "€"],
    ["gbp", t("Pound", "Фунт"), "£"],
    ["date", t("Date", "Дата"), "31.12"],
    ["text", t("Text", "Текст"), "007"],
  ];
  const colours: Readonly<Record<SheetColor, string>> = {
    red: t("Red", "Красный"),
    orange: t("Orange", "Оранжевый"),
    yellow: t("Yellow", "Жёлтый"),
    green: t("Green", "Зелёный"),
    blue: t("Blue", "Синий"),
    purple: t("Purple", "Фиолетовый"),
    gray: t("Gray", "Серый"),
  };
  const swatches = (
    part: "fill" | "color",
    title: string,
    close: () => void,
  ) => (
    <div className="gx-swatches" role="group" aria-label={title}>
      <small>{title}</small>
      <div>
        {[undefined, ...sheetColors].map((colour) => (
          <button
            key={colour ?? "none"}
            type="button"
            data-item
            data-part={part}
            data-colour={colour}
            aria-pressed={style?.[part] === colour}
            aria-label={colour ? colours[colour] : t("No colour", "Без цвета")}
            title={colour ? colours[colour] : t("No colour", "Без цвета")}
            onClick={() => {
              close();
              run({ kind: "style", style: { [part]: colour } });
            }}
          >
            {part === "color" && colour ? "A" : null}
          </button>
        ))}
      </div>
    </div>
  );
  const total = (
    name: Extract<SheetCommand, { kind: "total" }>["name"],
    label: string,
  ) => ({
    label,
    icon: "sum" as const,
    onSelect: () => run({ kind: "total", name }),
  });
  const format =
    formats.find(([id]) => id === style?.format)?.[1] ?? formats[0][1];
  return (
    <div
      className="gx-sheet-tools"
      role="toolbar"
      inert={off}
      aria-label={t("Formatting", "Форматирование")}
      onMouseDown={(event) => event.preventDefault()}
    >
      <IconButton
        icon="bold"
        label={t("Bold (Ctrl+B)", "Жирный (Ctrl+B)")}
        aria-pressed={Boolean(style?.bold)}
        onClick={() => run({ kind: "style", style: { bold: !style?.bold } })}
      />
      <IconButton
        icon="italic"
        label={t("Italic (Ctrl+I)", "Курсив (Ctrl+I)")}
        aria-pressed={Boolean(style?.italic)}
        onClick={() =>
          run({ kind: "style", style: { italic: !style?.italic } })
        }
      />
      <Popover
        className="gx-icon-button"
        label={t("Colour", "Цвет")}
        trigger={<Icon name="brush" />}
        popupClassName="gx-colours"
      >
        {(close) => (
          <>
            {swatches("fill", t("Cell", "Ячейка"), close)}
            {swatches("color", t("Text", "Текст"), close)}
          </>
        )}
      </Popover>
      <Menu
        className="gx-icon-button"
        label={t("Alignment", "Выравнивание")}
        trigger={
          <Icon
            name={
              aligns.find(([id]) => id === style?.align)?.[1] ?? "alignLeft"
            }
          />
        }
        items={aligns.map(([id, icon, label]) => ({
          label,
          icon,
          checked: id === style?.align,
          onSelect: () =>
            run({
              kind: "style",
              style: { align: id === style?.align ? undefined : id },
            }),
        }))}
      />
      <i />
      <Menu
        className="gx-doc-style"
        label={`${t("Number format", "Формат числа")}: ${format}`}
        trigger={
          <>
            <span>
              {format}
            </span>
            <Icon name="down" />
          </>
        }
        items={[
          ...formats.map(([id, label, hint]) => ({
            label,
            hint,
            checked: id === style?.format,
            onSelect: () =>
              run({
                kind: "style",
                style: { format: id, digits: undefined },
              }),
          })),
          "-",
          {
            label: t("More decimals", "Больше знаков после запятой"),
            icon: "plus",
            onSelect: () => run({ kind: "digits", by: 1 }),
          },
          {
            label: t("Fewer decimals", "Меньше знаков после запятой"),
            icon: "minus",
            onSelect: () => run({ kind: "digits", by: -1 }),
          },
        ]}
      />
      <i />
      <Menu
        className="gx-icon-button"
        label={t("Totals", "Итоги")}
        trigger={<Icon name="sum" />}
        items={[
          total("SUM", t("Sum", "Сумма")),
          total("AVERAGE", t("Average", "Среднее")),
          total("COUNT", t("Count", "Количество")),
          total("MIN", t("Smallest", "Наименьшее")),
          total("MAX", t("Largest", "Наибольшее")),
        ]}
      />
      <Menu
        className="gx-icon-button"
        label={t("Rows and columns", "Строки и колонки")}
        trigger={<Icon name="table" />}
        items={[
          {
            label: t("Row above", "Строка выше"),
            icon: "plus",
            onSelect: () => run({ kind: "insert", axis: "row", after: false }),
          },
          {
            label: t("Row below", "Строка ниже"),
            icon: "plus",
            onSelect: () => run({ kind: "insert", axis: "row", after: true }),
          },
          {
            label: t("Column to the left", "Колонка слева"),
            icon: "plus",
            onSelect: () =>
              run({ kind: "insert", axis: "column", after: false }),
          },
          {
            label: t("Column to the right", "Колонка справа"),
            icon: "plus",
            onSelect: () =>
              run({ kind: "insert", axis: "column", after: true }),
          },
          "-",
          {
            label: t("Delete row", "Удалить строку"),
            icon: "minus",
            onSelect: () => run({ kind: "delete", axis: "row", after: false }),
          },
          {
            label: t("Delete column", "Удалить колонку"),
            icon: "minus",
            onSelect: () =>
              run({ kind: "delete", axis: "column", after: false }),
          },
          "-",
          {
            label: t("Keep the header in view", "Закрепить шапку"),
            checked: frozen,
            onSelect: () => run({ kind: "freeze" }),
          },
          {
            label: t("Clear formatting", "Убрать оформление"),
            icon: "close",
            onSelect: () => run({ kind: "style", style: null }),
          },
        ]}
      />
    </div>
  );
}

const SHOWN = 200;

export function ColumnFilter({
  values,
  chosen,
  onChange,
}: {
  values: ReadonlyMap<string, number>;
  chosen: ReadonlySet<string> | null;
  onChange: (values: ReadonlySet<string> | null) => void;
}) {
  const { t, locale } = usePreferences();
  const [query, setQuery] = useState("");
  const all = [...values.keys()].sort(
    new Intl.Collator(locale, { numeric: true }).compare,
  );
  const wanted = query.trim().toLowerCase();
  const found = all.filter((value) => value.toLowerCase().includes(wanted));
  const set = (next: ReadonlySet<string>) =>
    onChange(next.size === all.length ? null : next);
  const whole = found.every((value) => chosen?.has(value) ?? true);
  const mark = (on: boolean) => (
    <span className="gx-check" aria-hidden="true">
      {on && <Icon name="check" />}
    </span>
  );
  return (
    <div className="gx-column-filter">
      <hr />
      <input
        type="search"
        value={query}
        aria-label={t("Filter values", "Фильтр по значениям")}
        placeholder={t("Filter values", "Фильтр по значениям")}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div role="group">
        {found.length > 1 && (
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={whole}
            data-item
            className="gx-item"
            onClick={() => {
              const next = new Set(chosen ?? all);
              for (const value of found)
                if (whole) next.delete(value);
                else next.add(value);
              set(next);
            }}
          >
            {mark(whole)}
            <span className="gx-item-label">
              {wanted ? t("All found", "Все найденные") : t("All", "Все")}
            </span>
          </button>
        )}
        {found.slice(0, SHOWN).map((value) => {
          const on = chosen?.has(value) ?? true;
          return (
            <button
              key={value}
              type="button"
              role="menuitemcheckbox"
              aria-checked={on}
              data-item
              className="gx-item"
              onClick={() => {
                const next = new Set(chosen ?? all);
                if (on) next.delete(value);
                else next.add(value);
                set(next);
              }}
            >
              {mark(on)}
              <span className="gx-item-label">
                {value || t("Empty", "Пусто")}
              </span>
              <small>{values.get(value)}</small>
            </button>
          );
        })}
        {!found.length && <p>{t("Nothing found", "Ничего не найдено")}</p>}
      </div>
    </div>
  );
}
